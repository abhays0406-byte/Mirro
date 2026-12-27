import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import * as Y from 'yjs';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { formatBoardObject } from '../utils/boardAccess.js';
import { readAllObjectsFromYDoc, writeObjectToYMap } from './yjsObjectSync.js';

const boardQueues = new Map<string, Promise<unknown>>();

export function enqueueBoardTask<T>(boardId: string, task: () => Promise<T>): Promise<T> {
  const prev = boardQueues.get(boardId) || Promise.resolve();
  const next = prev.then(task, task);
  const tracked = next.catch(() => {}).finally(() => {
    if (boardQueues.get(boardId) === tracked) {
      boardQueues.delete(boardId);
    }
  });
  boardQueues.set(boardId, tracked);
  return next;
}

function sha256Hex(data: Uint8Array | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function reconcileBoardObjectsSql(
  tx: Prisma.TransactionClient,
  boardId: string,
  ydoc: Y.Doc
): Promise<number> {
  const objects = readAllObjectsFromYDoc(ydoc, boardId);

  if (objects.length === 0) {
    await tx.boardObject.deleteMany({ where: { boardId } });
    return 0;
  }

  // For large boards (>50 objects) or full restores, deleteMany + createMany is O(1) SQL statements
  await tx.boardObject.deleteMany({ where: { boardId } });
  await tx.boardObject.createMany({
    data: objects.map((obj) => ({
      id: obj.id,
      boardId,
      type: obj.type,
      x: obj.x,
      y: obj.y,
      w: obj.w,
      h: obj.h,
      text: obj.text ?? '',
      zIndex: obj.zIndex,
      style: JSON.stringify(obj.style || {}),
    })),
  });

  return objects.length;
}

export async function appendIncrementalUpdate(
  boardId: string,
  update: Uint8Array
): Promise<{ skipped: boolean; sequence: number }> {
  return enqueueBoardTask(boardId, async () => {
    const hash = sha256Hex(update);

    return prisma.$transaction(async (tx) => {
      const boardExists = await tx.board.findUnique({
        where: { id: boardId },
        select: { id: true },
      });
      if (!boardExists) {
        return { skipped: true, sequence: 0 };
      }

      const duplicate = await tx.boardUpdate.findUnique({
        where: { boardId_hash: { boardId, hash } },
        select: { sequence: true },
      });
      if (duplicate) {
        return { skipped: true, sequence: duplicate.sequence };
      }

      const [lastUpdate, lastSnapshot] = await Promise.all([
        tx.boardUpdate.findFirst({
          where: { boardId },
          orderBy: { sequence: 'desc' },
          select: { sequence: true },
        }),
        tx.boardSnapshot.findFirst({
          where: { boardId },
          orderBy: { sequence: 'desc' },
          select: { sequence: true },
        }),
      ]);

      const nextSeq = Math.max(lastUpdate?.sequence ?? 0, lastSnapshot?.sequence ?? 0) + 1;

      await tx.boardUpdate.create({
        data: {
          boardId,
          sequence: nextSeq,
          update: Buffer.from(update),
          hash,
        },
      });

      return { skipped: false, sequence: nextSeq };
    });
  });
}

export async function createSnapshot(
  boardId: string,
  ydoc: Y.Doc,
  options: { force?: boolean; metadata?: Record<string, unknown> } = {}
) {
  return enqueueBoardTask(boardId, async () => {
    const stateBytes = Y.encodeStateAsUpdate(ydoc);
    const stateHash = sha256Hex(stateBytes);
    const objectCount = readAllObjectsFromYDoc(ydoc, boardId).length;

    return prisma.$transaction(async (tx) => {
      const latestSnapshot = await tx.boardSnapshot.findFirst({
        where: { boardId },
        orderBy: { sequence: 'desc' },
      });

      if (!options.force && latestSnapshot && latestSnapshot.stateHash === stateHash) {
        return { snapshot: latestSnapshot, deduplicated: true };
      }

      const latestUpdate = await tx.boardUpdate.findFirst({
        where: { boardId },
        orderBy: { sequence: 'desc' },
        select: { sequence: true },
      });

      const sequence = Math.max(
        latestUpdate?.sequence ?? 0,
        latestSnapshot?.sequence ?? 0
      );

      const snapshot = await tx.boardSnapshot.create({
        data: {
          boardId,
          sequence,
          state: Buffer.from(stateBytes),
          stateHash,
          objectCount,
          metadata: JSON.stringify(options.metadata || {}),
        },
      });

      await tx.board.update({
        where: { id: boardId },
        data: {
          yjsState: Buffer.from(stateBytes),
          updatedAt: new Date(),
        },
      });

      await reconcileBoardObjectsSql(tx, boardId, ydoc);

      return { snapshot, deduplicated: false };
    });
  });
}

export async function compactBoardUpdates(
  boardId: string,
  retentionCount = env.compactionRetentionUpdates
): Promise<{ deletedCount: number }> {
  return enqueueBoardTask(boardId, async () => {
    const latestSnapshot = await prisma.boardSnapshot.findFirst({
      where: { boardId },
      orderBy: { sequence: 'desc' },
      select: { sequence: true },
    });

    if (!latestSnapshot) {
      return { deletedCount: 0 };
    }

    const coveredUpdates = await prisma.boardUpdate.findMany({
      where: {
        boardId,
        sequence: { lte: latestSnapshot.sequence },
      },
      orderBy: { sequence: 'desc' },
      select: { id: true, sequence: true },
    });

    if (coveredUpdates.length <= retentionCount) {
      return { deletedCount: 0 };
    }

    const toDeleteIds = coveredUpdates.slice(retentionCount).map((u) => u.id);
    if (toDeleteIds.length === 0) {
      return { deletedCount: 0 };
    }

    const result = await prisma.boardUpdate.deleteMany({
      where: {
        boardId,
        id: { in: toDeleteIds },
      },
    });

    return { deletedCount: result.count };
  });
}

export async function recoverBoardDoc(boardId: string): Promise<{
  ydoc: Y.Doc;
  recoveredFromSnapshotSeq: number;
  replayedUpdatesCount: number;
}> {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: { id: true, yjsState: true },
  });

  if (!board) {
    throw new Error(`Board ${boardId} not found`);
  }

  const snapshots = await prisma.boardSnapshot.findMany({
    where: { boardId },
    orderBy: { sequence: 'desc' },
    take: 5,
  });

  let ydoc = new Y.Doc();
  let recoveredSeq = 0;
  let loadedFromSnapshot = false;
  let hadCorruptedSnapshot = false;

  for (const snap of snapshots) {
    const candidate = new Y.Doc();
    try {
      Y.applyUpdate(candidate, new Uint8Array(snap.state), 'db-load');
      ydoc = candidate;
      recoveredSeq = snap.sequence;
      loadedFromSnapshot = true;
      break;
    } catch (err) {
      hadCorruptedSnapshot = true;
      candidate.destroy();
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'corrupted_snapshot_fallback',
          boardId,
          snapshotId: snap.id,
          sequence: snap.sequence,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // Fallback to Board.yjsState if no snapshot succeeded
  if (!loadedFromSnapshot && board.yjsState && board.yjsState.length > 0) {
    try {
      Y.applyUpdate(ydoc, new Uint8Array(board.yjsState), 'db-load');
      loadedFromSnapshot = true;
    } catch (err) {
      hadCorruptedSnapshot = true;
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'corrupted_board_yjs_state',
          boardId,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // Replay incremental updates after recoveredSeq
  const updates = await prisma.boardUpdate.findMany({
    where: {
      boardId,
      sequence: { gt: recoveredSeq },
    },
    orderBy: { sequence: 'asc' },
  });

  let replayedUpdatesCount = 0;
  for (const row of updates) {
    try {
      Y.applyUpdate(ydoc, new Uint8Array(row.update), 'db-load');
      replayedUpdatesCount += 1;
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'corrupted_incremental_update',
          boardId,
          updateId: row.id,
          sequence: row.sequence,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // Seed from SQL BoardObject rows if Y.Doc is empty and SQL objects exist
  const objectsMap = ydoc.getMap('objects');
  if (objectsMap.size === 0) {
    const sqlObjects = await prisma.boardObject.findMany({
      where: { boardId },
      orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }],
    });

    if (sqlObjects.length > 0) {
      ydoc.transact(() => {
        for (const row of sqlObjects) {
          const formatted = formatBoardObject(row);
          writeObjectToYMap(
            ydoc,
            {
              ...formatted,
              createdAt: formatted.createdAt.toISOString(),
              updatedAt: formatted.updatedAt.toISOString(),
            },
            'db-seed'
          );
        }
      }, 'db-seed');
    } else if (hadCorruptedSnapshot && !loadedFromSnapshot && replayedUpdatesCount === 0) {
      throw new Error(`Unable to recover board ${boardId}: all snapshots and updates corrupted`);
    }
  }

  return {
    ydoc,
    recoveredFromSnapshotSeq: recoveredSeq,
    replayedUpdatesCount,
  };
}
