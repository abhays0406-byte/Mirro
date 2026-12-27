import { Role } from '@prisma/client';
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { boardRoomManager } from '../realtime/boardRoomManager.js';
import { readAllObjectsFromYDoc } from '../realtime/yjsObjectSync.js';
import { assertBoardAccess, formatBoardObject } from '../utils/boardAccess.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import {
  batchBoardObjectsSchema,
  createBoardObjectSchema,
  updateBoardObjectSchema,
} from '../validators/boardSchemas.js';

const router = Router({ mergeParams: true });
router.use(authenticate);

// GET /api/boards/:boardId/objects (any workspace member)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id);

    const activeRoom = boardRoomManager.getActiveRoom(boardId);
    if (activeRoom) {
      const objects = readAllObjectsFromYDoc(activeRoom.ydoc, boardId);
      res.status(200).json({
        success: true,
        objects,
        data: { objects },
      });
      return;
    }

    const rows = await prisma.boardObject.findMany({
      where: { boardId },
      orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }],
    });

    const objects = rows.map(formatBoardObject);

    res.status(200).json({
      success: true,
      objects,
      data: { objects },
    });
  })
);

// POST /api/boards/:boardId/objects (OWNER or EDITOR only)
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const data = createBoardObjectSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      const obj = await tx.boardObject.create({
        data: {
          ...(data.id ? { id: data.id } : {}),
          boardId,
          type: data.type,
          x: data.x,
          y: data.y,
          w: data.w,
          h: data.h,
          text: data.text ?? null,
          zIndex: data.zIndex ?? 0,
          style: JSON.stringify(data.style ?? {}),
        },
      });

      await tx.board.update({
        where: { id: boardId },
        data: { updatedAt: new Date() },
      });

      return obj;
    });

    const formatted = formatBoardObject(created);
    await boardRoomManager.getOrCreateRoom(boardId);
    boardRoomManager.applyRestCreate(boardId, {
      ...formatted,
      createdAt: formatted.createdAt.toISOString(),
      updatedAt: formatted.updatedAt.toISOString(),
    });

    res.status(201).json({
      success: true,
      id: formatted.id,
      object: formatted,
      data: { object: formatted },
    });
  })
);

// POST /api/boards/:boardId/objects/batch (OWNER or EDITOR only)
router.post(
  '/batch',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const payload = batchBoardObjectsSchema.parse(req.body);

    await prisma.$transaction(async (tx) => {
      if (payload.creates.length > 0) {
        await tx.boardObject.createMany({
          data: payload.creates.map((c) => ({
            ...(c.id ? { id: c.id } : {}),
            boardId,
            type: c.type,
            x: c.x,
            y: c.y,
            w: c.w,
            h: c.h,
            text: c.text ?? null,
            zIndex: c.zIndex ?? 0,
            style: JSON.stringify(c.style ?? {}),
          })),
        });
      }

      for (const u of payload.updates) {
        const existing = await tx.boardObject.findFirst({
          where: { id: u.id, boardId },
        });
        if (!existing) continue;

        let mergedStyle: Record<string, unknown> | undefined;
        if (u.data.style !== undefined) {
          let prevStyle: Record<string, unknown> = {};
          try {
            prevStyle = JSON.parse(existing.style || '{}');
          } catch {
            prevStyle = {};
          }
          mergedStyle = { ...prevStyle, ...u.data.style };
        }

        await tx.boardObject.update({
          where: { id: u.id },
          data: {
            ...(u.data.type !== undefined ? { type: u.data.type } : {}),
            ...(u.data.x !== undefined ? { x: u.data.x } : {}),
            ...(u.data.y !== undefined ? { y: u.data.y } : {}),
            ...(u.data.w !== undefined ? { w: u.data.w } : {}),
            ...(u.data.h !== undefined ? { h: u.data.h } : {}),
            ...(u.data.text !== undefined ? { text: u.data.text } : {}),
            ...(u.data.zIndex !== undefined ? { zIndex: u.data.zIndex } : {}),
            ...(mergedStyle !== undefined ? { style: JSON.stringify(mergedStyle) } : {}),
          },
        });
      }

      if (payload.deletes.length > 0) {
        await tx.boardObject.deleteMany({
          where: {
            boardId,
            id: { in: payload.deletes },
          },
        });
      }

      await tx.board.update({
        where: { id: boardId },
        data: { updatedAt: new Date() },
      });
    });

    res.status(200).json({
      success: true,
      data: { message: 'Batch sync completed' },
    });
  })
);

// PATCH /api/boards/:boardId/objects/:objectId (OWNER or EDITOR only)
router.patch(
  '/:objectId',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const objectId = req.params.objectId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const data = updateBoardObjectSchema.parse(req.body);

    const existing = await prisma.boardObject.findFirst({
      where: { id: objectId, boardId },
    });

    if (!existing) {
      throw new AppError('Board object not found', 404, 'OBJECT_NOT_FOUND');
    }

    let mergedStyle: Record<string, unknown> | undefined;
    if (data.style !== undefined) {
      let prevStyle: Record<string, unknown> = {};
      try {
        prevStyle = JSON.parse(existing.style || '{}');
      } catch {
        prevStyle = {};
      }
      mergedStyle = { ...prevStyle, ...data.style };
    }

    const updated = await prisma.$transaction(async (tx) => {
      const obj = await tx.boardObject.update({
        where: { id: objectId },
        data: {
          ...(data.type !== undefined ? { type: data.type } : {}),
          ...(data.x !== undefined ? { x: data.x } : {}),
          ...(data.y !== undefined ? { y: data.y } : {}),
          ...(data.w !== undefined ? { w: data.w } : {}),
          ...(data.h !== undefined ? { h: data.h } : {}),
          ...(data.text !== undefined ? { text: data.text } : {}),
          ...(data.zIndex !== undefined ? { zIndex: data.zIndex } : {}),
          ...(mergedStyle !== undefined ? { style: JSON.stringify(mergedStyle) } : {}),
        },
      });

      await tx.board.update({
        where: { id: boardId },
        data: { updatedAt: new Date() },
      });

      return obj;
    });

    const formatted = formatBoardObject(updated);
    await boardRoomManager.getOrCreateRoom(boardId);
    boardRoomManager.applyRestUpdate(boardId, objectId, {
      ...formatted,
      createdAt: formatted.createdAt.toISOString(),
      updatedAt: formatted.updatedAt.toISOString(),
    });

    res.status(200).json({
      success: true,
      object: formatted,
      data: { object: formatted },
    });
  })
);

// DELETE /api/boards/:boardId/objects/:objectId (OWNER or EDITOR only)
router.delete(
  '/:objectId',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const objectId = req.params.objectId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);

    const existing = await prisma.boardObject.findFirst({
      where: { id: objectId, boardId },
    });

    if (!existing) {
      throw new AppError('Board object not found', 404, 'OBJECT_NOT_FOUND');
    }

    await prisma.$transaction([
      prisma.boardObject.delete({ where: { id: objectId } }),
      prisma.board.update({
        where: { id: boardId },
        data: { updatedAt: new Date() },
      }),
    ]);

    await boardRoomManager.getOrCreateRoom(boardId);
    boardRoomManager.applyRestDelete(boardId, objectId);

    res.status(200).json({
      success: true,
      data: { message: 'Object deleted successfully' },
    });
  })
);

export default router;
