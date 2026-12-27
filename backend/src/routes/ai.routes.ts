import { Role } from '@prisma/client';
import { Router } from 'express';
import { aiJobManager, formatAIJob } from '../ai/aiJobManager.js';
import { clusterRequestSchema, diagramRequestSchema } from '../ai/aiSchemas.js';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimiter.js';
import { boardRoomManager } from '../realtime/boardRoomManager.js';
import { recoverBoardDoc } from '../realtime/persistenceService.js';
import { readAllObjectsFromYDoc, type SyncedBoardObject } from '../realtime/yjsObjectSync.js';
import { assertBoardAccess } from '../utils/boardAccess.js';
import { AppError, asyncHandler } from '../utils/errors.js';

async function getCurrentBoardObjects(boardId: string): Promise<SyncedBoardObject[]> {
  const activeRoom = boardRoomManager.getActiveRoom(boardId);
  if (activeRoom) {
    return readAllObjectsFromYDoc(activeRoom.ydoc, boardId);
  }
  const recovered = await recoverBoardDoc(boardId);
  try {
    return readAllObjectsFromYDoc(recovered.ydoc, boardId);
  } finally {
    recovered.ydoc.destroy();
  }
}

export const boardAiRouter = Router({ mergeParams: true });
boardAiRouter.use(authenticate);

// POST /api/boards/:boardId/ai/cluster (OWNER, EDITOR)
boardAiRouter.post(
  '/cluster',
  aiRateLimiter,
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const { board } = await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const data = clusterRequestSchema.parse(req.body);

    const allObjects = await getCurrentBoardObjects(boardId);
    const objMap = new Map(allObjects.map((o) => [o.id, o]));

    const selectedNotes = Array.from(new Set(data.noteIds))
      .map((id) => objMap.get(id))
      .filter((o): o is SyncedBoardObject => Boolean(o && o.type === 'sticky'));

    if (selectedNotes.length < 2) {
      throw new AppError(
        'At least 2 existing sticky notes must be selected for clustering',
        400,
        'INSUFFICIENT_STICKY_NOTES'
      );
    }

    const job = await aiJobManager.enqueueJob({
      boardId,
      workspaceId: board.workspaceId,
      requestedById: req.user!.id,
      type: 'CLUSTER',
      input: {
        notes: selectedNotes.map((n) => ({ id: n.id, text: n.text })),
      },
    });

    res.status(202).json({
      success: true,
      data: { job },
    });
  })
);

// POST /api/boards/:boardId/ai/diagram (OWNER, EDITOR)
boardAiRouter.post(
  '/diagram',
  aiRateLimiter,
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const { board } = await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const data = diagramRequestSchema.parse(req.body);

    const job = await aiJobManager.enqueueJob({
      boardId,
      workspaceId: board.workspaceId,
      requestedById: req.user!.id,
      type: 'DIAGRAM',
      input: { prompt: data.prompt },
    });

    res.status(202).json({
      success: true,
      data: { job },
    });
  })
);

// POST /api/boards/:boardId/ai/summarize (OWNER, EDITOR, COMMENTER)
boardAiRouter.post(
  '/summarize',
  aiRateLimiter,
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const { board } = await assertBoardAccess(boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
      Role.COMMENTER,
    ]);

    const allObjects = await getCurrentBoardObjects(boardId);
    const compactObjects = allObjects.slice(0, 250).map((o) => ({
      id: o.id,
      type: o.type,
      text: (o.text || '').slice(0, 300),
    }));

    const job = await aiJobManager.enqueueJob({
      boardId,
      workspaceId: board.workspaceId,
      requestedById: req.user!.id,
      type: 'SUMMARY',
      input: { objects: compactObjects },
    });

    res.status(202).json({
      success: true,
      data: { job },
    });
  })
);

// GET /api/boards/:boardId/ai/jobs (any workspace member)
boardAiRouter.get(
  '/jobs',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id);

    const jobs = await prisma.aIJob.findMany({
      where: { boardId },
      include: { requestedBy: true },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    res.status(200).json({
      success: true,
      data: { jobs: jobs.map(formatAIJob) },
    });
  })
);

export const aiJobsRouter = Router();
aiJobsRouter.use(authenticate);

// GET /api/ai/jobs/:jobId
aiJobsRouter.get(
  '/:jobId',
  asyncHandler(async (req, res) => {
    const jobId = req.params.jobId as string;
    const job = await prisma.aIJob.findUnique({
      where: { id: jobId },
      include: { requestedBy: true },
    });

    if (!job) {
      throw new AppError('AI job not found', 404, 'AI_JOB_NOT_FOUND');
    }

    await assertBoardAccess(job.boardId, req.user!.id);

    res.status(200).json({
      success: true,
      data: { job: formatAIJob(job) },
    });
  })
);

// POST /api/ai/jobs/:jobId/cancel
aiJobsRouter.post(
  '/:jobId/cancel',
  asyncHandler(async (req, res) => {
    const jobId = req.params.jobId as string;
    const existing = await prisma.aIJob.findUnique({ where: { id: jobId } });
    if (!existing) {
      throw new AppError('AI job not found', 404, 'AI_JOB_NOT_FOUND');
    }

    const { role } = await assertBoardAccess(existing.boardId, req.user!.id);
    if (existing.requestedById !== req.user!.id && role !== Role.OWNER) {
      throw new AppError('You can only cancel your own AI jobs', 403, 'FORBIDDEN');
    }

    const job = await aiJobManager.cancelJob(jobId);
    res.status(200).json({
      success: true,
      data: { job },
    });
  })
);

// POST /api/ai/jobs/:jobId/retry
aiJobsRouter.post(
  '/:jobId/retry',
  asyncHandler(async (req, res) => {
    const jobId = req.params.jobId as string;
    const existing = await prisma.aIJob.findUnique({ where: { id: jobId } });
    if (!existing) {
      throw new AppError('AI job not found', 404, 'AI_JOB_NOT_FOUND');
    }

    const { role } = await assertBoardAccess(existing.boardId, req.user!.id);
    if (existing.requestedById !== req.user!.id && role !== Role.OWNER) {
      throw new AppError('You can only retry your own AI jobs', 403, 'FORBIDDEN');
    }

    const job = await aiJobManager.retryJob(jobId);
    res.status(202).json({
      success: true,
      data: { job },
    });
  })
);
