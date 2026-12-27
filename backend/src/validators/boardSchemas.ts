import { z } from 'zod';

export const boardObjectTypeSchema = z.enum([
  'sticky',
  'rectangle',
  'ellipse',
  'text',
  'connector',
  'frame',
]);

export const createBoardSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Board title is required')
    .max(120, 'Board title must be at most 120 characters'),
});

export const updateBoardSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Board title is required')
    .max(120, 'Board title must be at most 120 characters')
    .optional(),
  thumbnailData: z.string().max(50000).nullable().optional(),
});

export const boardObjectStyleSchema = z.record(z.unknown());

export const createBoardObjectSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  type: boardObjectTypeSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite(),
  h: z.number().finite(),
  text: z.string().max(10000).optional().nullable(),
  zIndex: z.number().int().optional(),
  style: boardObjectStyleSchema.optional(),
});

export const updateBoardObjectSchema = z.object({
  type: boardObjectTypeSchema.optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  w: z.number().finite().optional(),
  h: z.number().finite().optional(),
  text: z.string().max(10000).optional().nullable(),
  zIndex: z.number().int().optional(),
  style: boardObjectStyleSchema.optional(),
});

export const batchBoardObjectsSchema = z.object({
  creates: z.array(createBoardObjectSchema).max(500).optional().default([]),
  updates: z
    .array(
      z.object({
        id: z.string().min(1),
        data: updateBoardObjectSchema,
      })
    )
    .max(500)
    .optional()
    .default([]),
  deletes: z.array(z.string().min(1)).max(500).optional().default([]),
});
