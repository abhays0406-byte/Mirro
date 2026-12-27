import { Role } from '@prisma/client';
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { ROLE_PERMISSIONS, requireWorkspaceRole } from '../middleware/rbac.js';
import { assertBoardAccess, formatBoardObject } from '../utils/boardAccess.js';
import { asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';
import { createBoardSchema, updateBoardSchema } from '../validators/boardSchemas.js';

export const workspaceBoardsRouter = Router({ mergeParams: true });
workspaceBoardsRouter.use(authenticate);

// Create board inside a workspace (OWNER or EDITOR)
workspaceBoardsRouter.post(
  '/',
  requireWorkspaceRole(Role.OWNER, Role.EDITOR),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const data = createBoardSchema.parse(req.body);

    const board = await prisma.board.create({
      data: {
        workspaceId,
        title: data.title,
        createdById: req.user!.id,
      },
      include: {
        createdBy: true,
        _count: { select: { objects: true } },
      },
    });

    res.status(201).json({
      success: true,
      data: {
        board: {
          id: board.id,
          workspaceId: board.workspaceId,
          title: board.title,
          createdById: board.createdById,
          createdBy: toSafeUser(board.createdBy),
          thumbnailData: board.thumbnailData,
          objectCount: board._count.objects,
          previewObjects: [],
          createdAt: board.createdAt,
          updatedAt: board.updatedAt,
        },
      },
    });
  })
);

// List workspace boards (any workspace member)
workspaceBoardsRouter.get(
  '/',
  requireWorkspaceRole(),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;

    const boards = await prisma.board.findMany({
      where: { workspaceId },
      include: {
        createdBy: true,
        _count: { select: { objects: true } },
        objects: {
          take: 25,
          orderBy: { zIndex: 'asc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.status(200).json({
      success: true,
      data: {
        boards: boards.map((b) => ({
          id: b.id,
          workspaceId: b.workspaceId,
          title: b.title,
          createdById: b.createdById,
          createdBy: toSafeUser(b.createdBy),
          thumbnailData: b.thumbnailData,
          objectCount: b._count.objects,
          previewObjects: b.objects.map(formatBoardObject),
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        })),
      },
    });
  })
);

export const boardsRouter = Router();
boardsRouter.use(authenticate);

// Get board details (any workspace member)
boardsRouter.get(
  '/:boardId',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const { board, role } = await assertBoardAccess(boardId, req.user!.id);

    res.status(200).json({
      success: true,
      data: {
        board: {
          id: board.id,
          workspaceId: board.workspaceId,
          workspace: board.workspace,
          title: board.title,
          createdById: board.createdById,
          createdBy: toSafeUser(board.createdBy),
          thumbnailData: board.thumbnailData,
          myRole: role,
          permissions: ROLE_PERMISSIONS[role],
          createdAt: board.createdAt,
          updatedAt: board.updatedAt,
        },
      },
    });
  })
);

// Update/rename board (OWNER or EDITOR)
boardsRouter.patch(
  '/:boardId',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const data = updateBoardSchema.parse(req.body);

    const updated = await prisma.board.update({
      where: { id: boardId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.thumbnailData !== undefined ? { thumbnailData: data.thumbnailData } : {}),
      },
      include: {
        createdBy: true,
        _count: { select: { objects: true } },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        board: {
          id: updated.id,
          workspaceId: updated.workspaceId,
          title: updated.title,
          createdById: updated.createdById,
          createdBy: toSafeUser(updated.createdBy),
          thumbnailData: updated.thumbnailData,
          objectCount: updated._count.objects,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
        },
      },
    });
  })
);

// Delete board (OWNER or EDITOR)
boardsRouter.delete(
  '/:boardId',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);

    await prisma.board.delete({ where: { id: boardId } });

    res.status(200).json({
      success: true,
      data: { message: 'Board deleted successfully' },
    });
  })
);

// Duplicate board (OWNER or EDITOR)
boardsRouter.post(
  '/:boardId/duplicate',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const { board } = await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);

    const sourceObjects = await prisma.boardObject.findMany({
      where: { boardId },
      orderBy: { zIndex: 'asc' },
    });

    const duplicated = await prisma.$transaction(async (tx) => {
      const newBoard = await tx.board.create({
        data: {
          workspaceId: board.workspaceId,
          title: `${board.title} (Copy)`,
          createdById: req.user!.id,
          thumbnailData: board.thumbnailData,
        },
        include: {
          createdBy: true,
        },
      });

      if (sourceObjects.length > 0) {
        await tx.boardObject.createMany({
          data: sourceObjects.map((obj) => ({
            boardId: newBoard.id,
            type: obj.type,
            x: obj.x,
            y: obj.y,
            w: obj.w,
            h: obj.h,
            text: obj.text,
            zIndex: obj.zIndex,
            style: obj.style,
          })),
        });
      }

      return newBoard;
    });

    res.status(201).json({
      success: true,
      data: {
        board: {
          id: duplicated.id,
          workspaceId: duplicated.workspaceId,
          title: duplicated.title,
          createdById: duplicated.createdById,
          createdBy: toSafeUser(duplicated.createdBy),
          thumbnailData: duplicated.thumbnailData,
          objectCount: sourceObjects.length,
          createdAt: duplicated.createdAt,
          updatedAt: duplicated.updatedAt,
        },
      },
    });
  })
);
