import { Role } from '@prisma/client';
import { Router } from 'express';
import * as Y from 'yjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { boardRoomManager } from '../realtime/boardRoomManager.js';
import { createSnapshot, recoverBoardDoc } from '../realtime/persistenceService.js';
import { readAllObjectsFromYDoc } from '../realtime/yjsObjectSync.js';
import { assertBoardAccess } from '../utils/boardAccess.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';

const router = Router({ mergeParams: true });
router.use(authenticate);

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const createVersionSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, 'Version label is required')
    .max(120, 'Version label must be at most 120 characters'),
  description: z.string().trim().max(500).optional().nullable(),
});

function formatVersion(v: {
  id: string;
  boardId: string;
  snapshotId: string;
  label: string;
  description: string | null;
  kind: string;
  createdAt: Date;
  createdBy: Parameters<typeof toSafeUser>[0];
  snapshot: { id: string; sequence: number; objectCount: number; createdAt: Date };
}) {
  return {
    id: v.id,
    boardId: v.boardId,
    snapshotId: v.snapshotId,
    label: v.label,
    description: v.description,
    kind: v.kind,
    sequence: v.snapshot.sequence,
    objectCount: v.snapshot.objectCount,
    createdAt: v.createdAt,
    createdBy: toSafeUser(v.createdBy),
  };
}

// GET /api/boards/:boardId/versions (any workspace member)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id);

    const { page, limit } = paginationQuerySchema.parse(req.query);
    const skip = (page - 1) * limit;

    const [versions, total] = await Promise.all([
      prisma.boardVersion.findMany({
        where: { boardId },
        include: {
          createdBy: true,
          snapshot: {
            select: { id: true, sequence: true, objectCount: true, createdAt: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.boardVersion.count({ where: { boardId } }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        versions: versions.map(formatVersion),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    });
  })
);

// POST /api/boards/:boardId/versions (OWNER or EDITOR)
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);
    const data = createVersionSchema.parse(req.body);

    const activeRoom = boardRoomManager.getActiveRoom(boardId);
    let ydoc: Y.Doc;
    let shouldDestroy = false;

    if (activeRoom) {
      ydoc = activeRoom.ydoc;
    } else {
      const recovered = await recoverBoardDoc(boardId);
      ydoc = recovered.ydoc;
      shouldDestroy = true;
    }

    try {
      const { snapshot } = await createSnapshot(boardId, ydoc, {
        force: true,
        metadata: { source: 'manual-version', label: data.label },
      });

      const version = await prisma.boardVersion.create({
        data: {
          boardId,
          snapshotId: snapshot.id,
          createdById: req.user!.id,
          label: data.label,
          description: data.description || null,
          kind: 'MANUAL',
        },
        include: {
          createdBy: true,
          snapshot: {
            select: { id: true, sequence: true, objectCount: true, createdAt: true },
          },
        },
      });

      res.status(201).json({
        success: true,
        data: { version: formatVersion(version) },
      });
    } finally {
      if (shouldDestroy) {
        ydoc.destroy();
      }
    }
  })
);

// GET /api/boards/:boardId/versions/:versionId (any workspace member)
router.get(
  '/:versionId',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const versionId = req.params.versionId as string;
    await assertBoardAccess(boardId, req.user!.id);

    const version = await prisma.boardVersion.findFirst({
      where: { id: versionId, boardId },
      include: {
        createdBy: true,
        snapshot: {
          select: { id: true, sequence: true, objectCount: true, createdAt: true },
        },
      },
    });

    if (!version) {
      throw new AppError('Version not found', 404, 'VERSION_NOT_FOUND');
    }

    res.status(200).json({
      success: true,
      data: { version: formatVersion(version) },
    });
  })
);

// GET /api/boards/:boardId/versions/:versionId/preview (any workspace member)
router.get(
  '/:versionId/preview',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const versionId = req.params.versionId as string;
    await assertBoardAccess(boardId, req.user!.id);

    const version = await prisma.boardVersion.findFirst({
      where: { id: versionId, boardId },
      include: {
        createdBy: true,
        snapshot: true,
      },
    });

    if (!version) {
      throw new AppError('Version not found', 404, 'VERSION_NOT_FOUND');
    }

    const tempDoc = new Y.Doc();
    try {
      Y.applyUpdate(tempDoc, new Uint8Array(version.snapshot.state));
      const objects = readAllObjectsFromYDoc(tempDoc, boardId);

      res.status(200).json({
        success: true,
        data: {
          version: formatVersion(version),
          objects,
        },
      });
    } finally {
      tempDoc.destroy();
    }
  })
);

// POST /api/boards/:boardId/versions/:versionId/restore (OWNER or EDITOR)
router.post(
  '/:versionId/restore',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const versionId = req.params.versionId as string;
    await assertBoardAccess(boardId, req.user!.id, [Role.OWNER, Role.EDITOR]);

    const targetVersion = await prisma.boardVersion.findFirst({
      where: { id: versionId, boardId },
      include: { snapshot: true },
    });

    if (!targetVersion) {
      throw new AppError('Version not found', 404, 'VERSION_NOT_FOUND');
    }

    // 1. Create safety snapshot of current live state before restore
    const room = await boardRoomManager.getOrCreateRoom(boardId);
    const { snapshot: safetySnapshot } = await createSnapshot(boardId, room.ydoc, {
      force: true,
      metadata: { source: 'pre-restore-safety', targetVersionId: versionId },
    });

    await prisma.boardVersion.create({
      data: {
        boardId,
        snapshotId: safetySnapshot.id,
        createdById: req.user!.id,
        label: `Before restore to "${targetVersion.label}"`,
        kind: 'AUTO',
      },
    });

    // 2. Read target historical objects from snapshot
    const targetDoc = new Y.Doc();
    let targetObjects;
    try {
      Y.applyUpdate(targetDoc, new Uint8Array(targetVersion.snapshot.state));
      targetObjects = readAllObjectsFromYDoc(targetDoc, boardId);
    } finally {
      targetDoc.destroy();
    }

    // 3. Apply restore into the active Y.Doc (broadcasts to all connected WS clients)
    await boardRoomManager.restoreBoardObjects(boardId, targetObjects);

    // 4. Persist restored snapshot & record RESTORE version entry
    const { snapshot: restoredSnapshot } = await createSnapshot(boardId, room.ydoc, {
      force: true,
      metadata: { source: 'restore', restoredFromVersionId: versionId },
    });

    const restoreVersion = await prisma.boardVersion.create({
      data: {
        boardId,
        snapshotId: restoredSnapshot.id,
        createdById: req.user!.id,
        label: `Restored: ${targetVersion.label}`,
        description: `Restored from version created on ${targetVersion.createdAt.toISOString()}`,
        kind: 'RESTORE',
      },
      include: {
        createdBy: true,
        snapshot: {
          select: { id: true, sequence: true, objectCount: true, createdAt: true },
        },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        version: formatVersion(restoreVersion),
        objectCount: targetObjects.length,
      },
    });
  })
);

export default router;
