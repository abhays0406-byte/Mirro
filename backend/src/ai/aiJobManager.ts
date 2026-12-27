import crypto from 'crypto';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { eventsHub } from '../realtime/eventsHub.js';
import { AppError } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';
import { getAIProvider } from './aiProvider.js';
import {
  clusterOutputSchema,
  diagramOutputSchema,
  summaryOutputSchema,
  validateClusterOutput,
  validateDiagramOutput,
} from './aiSchemas.js';

export type AIJobType = 'CLUSTER' | 'DIAGRAM' | 'SUMMARY';
export type AIJobStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface FormattedAIJob {
  id: string;
  boardId: string;
  workspaceId: string;
  requestedById: string;
  requestedBy?: ReturnType<typeof toSafeUser>;
  type: AIJobType;
  status: AIJobStatus;
  progress: number;
  input: unknown;
  result: unknown;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

export function formatAIJob(row: any): FormattedAIJob {
  let parsedInput: unknown = {};
  let parsedResult: unknown = null;
  try {
    parsedInput = JSON.parse(row.input || '{}');
  } catch {
    parsedInput = {};
  }
  if (row.result) {
    try {
      parsedResult = JSON.parse(row.result);
    } catch {
      parsedResult = null;
    }
  }

  return {
    id: row.id,
    boardId: row.boardId,
    workspaceId: row.workspaceId,
    requestedById: row.requestedById,
    ...(row.requestedBy ? { requestedBy: toSafeUser(row.requestedBy) } : {}),
    type: row.type as AIJobType,
    status: row.status as AIJobStatus,
    progress: row.progress,
    input: parsedInput,
    result: parsedResult,
    error: row.error ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt ?? null,
  };
}

class AIJobManager {
  private queue: string[] = [];
  private activeCount = 0;
  private abortControllers = new Map<string, AbortController>();
  private cancelledIds = new Set<string>();

  async enqueueJob(params: {
    boardId: string;
    workspaceId: string;
    requestedById: string;
    type: AIJobType;
    input: unknown;
  }): Promise<FormattedAIJob> {
    const inputJson = JSON.stringify(params.input);
    const inputHash = crypto
      .createHash('sha256')
      .update(`${params.type}:${inputJson}`)
      .digest('hex');

    // Prevent duplicate in-flight jobs for identical board + type + input
    const existingActive = await prisma.aIJob.findFirst({
      where: {
        boardId: params.boardId,
        type: params.type,
        inputHash,
        status: { in: ['PENDING', 'QUEUED', 'PROCESSING'] },
      },
      include: { requestedBy: true },
    });

    if (existingActive) {
      return formatAIJob(existingActive);
    }

    const created = await prisma.aIJob.create({
      data: {
        boardId: params.boardId,
        workspaceId: params.workspaceId,
        requestedById: params.requestedById,
        type: params.type,
        status: 'QUEUED',
        progress: 5,
        input: inputJson,
        inputHash,
      },
      include: { requestedBy: true },
    });

    const formatted = formatAIJob(created);
    eventsHub.broadcastBoardEvent(params.boardId, 'ai:job_queued', { job: formatted });

    this.queue.push(created.id);
    this.drainQueue();

    return formatted;
  }

  private drainQueue(): void {
    while (this.activeCount < env.aiMaxConcurrentJobs && this.queue.length > 0) {
      const jobId = this.queue.shift()!;
      if (this.cancelledIds.has(jobId)) {
        this.cancelledIds.delete(jobId);
        continue;
      }
      this.activeCount += 1;
      void this.processJob(jobId).finally(() => {
        this.activeCount = Math.max(0, this.activeCount - 1);
        this.drainQueue();
      });
    }
  }

  private async updateJobState(
    jobId: string,
    data: {
      status?: AIJobStatus;
      progress?: number;
      result?: string | null;
      error?: string | null;
      completedAt?: Date | null;
    },
    eventName?: string
  ): Promise<FormattedAIJob | null> {
    const row = await prisma.aIJob
      .update({
        where: { id: jobId },
        data,
        include: { requestedBy: true },
      })
      .catch(() => null);

    if (!row) return null;
    const formatted = formatAIJob(row);
    if (eventName) {
      eventsHub.broadcastBoardEvent(row.boardId, eventName, { job: formatted });
    }
    return formatted;
  }

  private async processJob(jobId: string): Promise<void> {
    const jobRow = await prisma.aIJob.findUnique({
      where: { id: jobId },
      include: { requestedBy: true },
    });
    if (!jobRow || jobRow.status === 'CANCELLED') {
      return;
    }

    const controller = new AbortController();
    this.abortControllers.set(jobId, controller);

    try {
      await this.updateJobState(
        jobId,
        { status: 'PROCESSING', progress: 20, error: null },
        'ai:job_started'
      );

      const provider = getAIProvider();
      const input = JSON.parse(jobRow.input) as any;

      await this.updateJobState(jobId, { progress: 45 }, 'ai:job_progress');

      let resultData: unknown;

      if (jobRow.type === 'CLUSTER') {
        const notes = input.notes as Array<{ id: string; text: string }>;
        const noteIds = notes.map((n) => n.id);
        const systemPrompt =
          'You are an expert workshop facilitator. Group the provided sticky notes into meaningful themes. Return valid JSON matching: { "themes": [{ "name": string, "description": string, "noteIds": string[], "reasoning": string, "suggestedNotes": [{ "text": string }] }] }. Every noteIds entry MUST be an exact ID from the input. Do not modify or invent note IDs.';
        const userPrompt = `Cluster these sticky notes:\n${JSON.stringify(notes)}`;

        const raw = await provider.generateStructured(
          systemPrompt,
          userPrompt,
          clusterOutputSchema,
          controller.signal
        );
        resultData = validateClusterOutput(raw, noteIds);
      } else if (jobRow.type === 'DIAGRAM') {
        const prompt = String(input.prompt || '');
        const systemPrompt =
          'You are a system architect creating clean whiteboard diagrams. Return valid JSON matching: { "title": string, "objects": [{ "id": string, "type": "rectangle"|"ellipse"|"text"|"connector"|"frame", "x": number, "y": number, "w": number, "h": number, "text": string, "style": { "fill"?: hex, "stroke"?: hex, "arrowEnd"?: boolean, "startObjectId"?: string|null, "endObjectId"?: string|null, "endX"?: number, "endY"?: number } }] }. Use clean spacing (e.g. x/y steps of 240px, widths ~180px, heights ~90px). Connectors must reference valid object IDs in objects[].';
        const userPrompt = `Generate a structured whiteboard diagram for: ${prompt}`;

        const raw = await provider.generateStructured(
          systemPrompt,
          userPrompt,
          diagramOutputSchema,
          controller.signal
        );
        resultData = validateDiagramOutput(raw);
      } else if (jobRow.type === 'SUMMARY') {
        const objects = input.objects as Array<{ id: string; type: string; text: string }>;
        const systemPrompt =
          'You are an executive facilitator summarizing a collaborative whiteboard. Return valid JSON matching: { "overview": string, "themes": string[], "observations": string[], "blockers": string[], "openQuestions": string[], "actionItems": [{ "title": string, "description": string, "priority": "HIGH"|"MEDIUM"|"LOW", "relatedObjectIds": string[], "suggestedOwner": string|null, "suggestedDeadline": string|null }], "nextSteps": string[] }. Only suggest owners/deadlines if clearly implied, otherwise set null.';
        const userPrompt = `Analyze and summarize this whiteboard:\n${JSON.stringify(objects)}`;

        resultData = await provider.generateStructured(
          systemPrompt,
          userPrompt,
          summaryOutputSchema,
          controller.signal
        );
      } else {
        throw new AppError(`Unsupported AI job type: ${jobRow.type}`, 400, 'INVALID_JOB_TYPE');
      }

      if (controller.signal.aborted || this.cancelledIds.has(jobId)) {
        this.cancelledIds.delete(jobId);
        await this.updateJobState(
          jobId,
          { status: 'CANCELLED', completedAt: new Date() },
          'ai:job_cancelled'
        );
        return;
      }

      await this.updateJobState(jobId, { progress: 90 }, 'ai:job_progress');

      await this.updateJobState(
        jobId,
        {
          status: 'COMPLETED',
          progress: 100,
          result: JSON.stringify(resultData),
          error: null,
          completedAt: new Date(),
        },
        'ai:job_completed'
      );
    } catch (err) {
      if (this.cancelledIds.has(jobId) || controller.signal.aborted) {
        const current = await prisma.aIJob.findUnique({
          where: { id: jobId },
          select: { status: true },
        });
        if (current?.status === 'CANCELLED' || this.cancelledIds.has(jobId)) {
          this.cancelledIds.delete(jobId);
          await this.updateJobState(
            jobId,
            { status: 'CANCELLED', completedAt: new Date() },
            'ai:job_cancelled'
          );
          return;
        }
      }

      const safeMessage =
        err instanceof AppError
          ? err.message
          : 'AI processing failed due to an unexpected provider error';

      if (env.nodeEnv !== 'test') {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'ai_job_failed',
            jobId,
            boardId: jobRow.boardId,
            type: jobRow.type,
            error: safeMessage,
          })
        );
      }

      await this.updateJobState(
        jobId,
        {
          status: 'FAILED',
          error: safeMessage,
          completedAt: new Date(),
        },
        'ai:job_failed'
      );
    } finally {
      this.abortControllers.delete(jobId);
    }
  }

  async cancelJob(jobId: string): Promise<FormattedAIJob> {
    const job = await prisma.aIJob.findUnique({
      where: { id: jobId },
      include: { requestedBy: true },
    });
    if (!job) {
      throw new AppError('AI job not found', 404, 'AI_JOB_NOT_FOUND');
    }

    if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
      return formatAIJob(job);
    }

    this.cancelledIds.add(jobId);
    const controller = this.abortControllers.get(jobId);
    if (controller) {
      controller.abort(new Error('Cancelled by user'));
    }

    const updated = await this.updateJobState(
      jobId,
      { status: 'CANCELLED', completedAt: new Date() },
      'ai:job_cancelled'
    );
    return updated!;
  }

  async retryJob(jobId: string): Promise<FormattedAIJob> {
    const job = await prisma.aIJob.findUnique({
      where: { id: jobId },
      include: { requestedBy: true },
    });
    if (!job) {
      throw new AppError('AI job not found', 404, 'AI_JOB_NOT_FOUND');
    }

    if (job.status === 'QUEUED' || job.status === 'PROCESSING') {
      return formatAIJob(job);
    }

    this.cancelledIds.delete(jobId);
    const updated = await this.updateJobState(
      jobId,
      {
        status: 'QUEUED',
        progress: 5,
        error: null,
        result: null,
        completedAt: null,
      },
      'ai:job_queued'
    );

    this.queue.push(jobId);
    this.drainQueue();
    return updated!;
  }

  async shutdown(): Promise<void> {
    this.queue = [];
    for (const [id, controller] of this.abortControllers.entries()) {
      this.cancelledIds.add(id);
      controller.abort(new Error('Server shutting down'));
    }
    this.abortControllers.clear();
  }
}

export const aiJobManager = new AIJobManager();
