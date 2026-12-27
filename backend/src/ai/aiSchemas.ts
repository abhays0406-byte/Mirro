import { z } from 'zod';
import { AppError } from '../utils/errors.js';

export const clusterRequestSchema = z.object({
  noteIds: z
    .array(z.string().min(1))
    .min(2, 'Select at least 2 sticky notes to cluster')
    .max(100, 'At most 100 sticky notes can be clustered at once'),
});

export const diagramRequestSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(5, 'Diagram description must be at least 5 characters')
    .max(2000, 'Diagram description must be at most 2000 characters'),
});

export const clusterThemeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(400).default(''),
  noteIds: z.array(z.string().min(1)).min(1),
  reasoning: z.string().trim().max(600).default(''),
  suggestedNotes: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(400),
      })
    )
    .max(5)
    .optional()
    .default([]),
});

export const clusterOutputSchema = z.object({
  themes: z.array(clusterThemeSchema).min(1).max(20),
});

export type ClusterOutput = z.infer<typeof clusterOutputSchema>;

export function validateClusterOutput(
  output: ClusterOutput,
  allowedNoteIds: string[]
): ClusterOutput {
  const allowedSet = new Set(allowedNoteIds);
  const seen = new Set<string>();

  const sanitizedThemes = output.themes.map((theme) => {
    const cleanNoteIds: string[] = [];
    for (const id of theme.noteIds) {
      if (!allowedSet.has(id)) {
        throw new AppError(
          `AI returned unknown sticky note ID: ${id}`,
          422,
          'AI_INVALID_OUTPUT'
        );
      }
      if (!seen.has(id)) {
        seen.add(id);
        cleanNoteIds.push(id);
      }
    }
    return {
      ...theme,
      noteIds: cleanNoteIds,
    };
  }).filter((t) => t.noteIds.length > 0);

  if (sanitizedThemes.length === 0) {
    throw new AppError('AI clustering produced no valid themes', 422, 'AI_INVALID_OUTPUT');
  }

  return { themes: sanitizedThemes };
}

const safeColorRegex = /^(#[0-9A-Fa-f]{3,8}|transparent)$/;

export const diagramObjectStyleSchema = z
  .object({
    fill: z.string().regex(safeColorRegex).optional(),
    stroke: z.string().regex(safeColorRegex).optional(),
    strokeWidth: z.number().min(0).max(10).optional(),
    fontSize: z.number().min(10).max(64).optional(),
    fontWeight: z.enum(['normal', 'bold']).optional(),
    textAlign: z.enum(['left', 'center', 'right']).optional(),
    textColor: z.string().regex(safeColorRegex).optional(),
    opacity: z.number().min(0.1).max(1).optional(),
    arrowEnd: z.boolean().optional(),
    startObjectId: z.string().nullable().optional(),
    endObjectId: z.string().nullable().optional(),
    endX: z.number().finite().optional(),
    endY: z.number().finite().optional(),
  })
  .optional()
  .default({});

export const diagramObjectSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(['rectangle', 'ellipse', 'text', 'connector', 'frame']),
  x: z.number().finite().min(-10000).max(10000),
  y: z.number().finite().min(-10000).max(10000),
  w: z.number().finite().min(-10000).max(10000),
  h: z.number().finite().min(-10000).max(10000),
  text: z.string().max(1000).optional().default(''),
  style: diagramObjectStyleSchema,
});

export const diagramOutputSchema = z.object({
  title: z.string().trim().min(1).max(120).default('Generated Diagram'),
  objects: z.array(diagramObjectSchema).min(1).max(60),
});

export type DiagramOutput = z.infer<typeof diagramOutputSchema>;

export function validateDiagramOutput(output: DiagramOutput): DiagramOutput {
  const ids = new Set<string>();
  for (const obj of output.objects) {
    if (ids.has(obj.id)) {
      throw new AppError(`AI diagram contains duplicate object ID: ${obj.id}`, 422, 'AI_INVALID_OUTPUT');
    }
    ids.add(obj.id);

    if (obj.type !== 'connector' && (obj.w < 24 || obj.h < 24)) {
      throw new AppError(
        `AI diagram object ${obj.id} has invalid dimensions (${obj.w}x${obj.h})`,
        422,
        'AI_INVALID_OUTPUT'
      );
    }
  }

  for (const obj of output.objects) {
    if (obj.type === 'connector') {
      const startId = obj.style?.startObjectId;
      const endId = obj.style?.endObjectId;
      if (startId && !ids.has(startId)) {
        throw new AppError(
          `AI connector ${obj.id} references unknown startObjectId: ${startId}`,
          422,
          'AI_INVALID_OUTPUT'
        );
      }
      if (endId && !ids.has(endId)) {
        throw new AppError(
          `AI connector ${obj.id} references unknown endObjectId: ${endId}`,
          422,
          'AI_INVALID_OUTPUT'
        );
      }
    }
  }

  return output;
}

export const summaryActionItemSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).default(''),
  priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'),
  relatedObjectIds: z.array(z.string()).optional().default([]),
  suggestedOwner: z.string().trim().max(100).nullable().optional().default(null),
  suggestedDeadline: z.string().trim().max(100).nullable().optional().default(null),
});

export const summaryOutputSchema = z.object({
  overview: z.string().trim().min(1).max(2000),
  themes: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  observations: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
  blockers: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
  openQuestions: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
  actionItems: z.array(summaryActionItemSchema).max(30).default([]),
  nextSteps: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
});

export type SummaryOutput = z.infer<typeof summaryOutputSchema>;
