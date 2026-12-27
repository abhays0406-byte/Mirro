import * as Y from 'yjs';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { compactBoardUpdates, createSnapshot } from './persistenceService.js';

export interface WorkerJobStats {
  snapshotsCreated: number;
  snapshotsDeduplicated: number;
  compactionsRun: number;
  updatesCompacted: number;
  failures: number;
  activeLocks: number;
}

class BackgroundPersistenceWorker {
  private inFlightBoards = new Set<string>();
  private snapshotTimer: ReturnType<typeof setInterval> | null = null;
  private compactionTimer: ReturnType<typeof setInterval> | null = null;
  private stats: WorkerJobStats = {
    snapshotsCreated: 0,
    snapshotsDeduplicated: 0,
    compactionsRun: 0,
    updatesCompacted: 0,
    failures: 0,
    activeLocks: 0,
  };

  start(getDocForBoard: (boardId: string) => Y.Doc | undefined): void {
    if (this.snapshotTimer || this.compactionTimer) return;

    this.snapshotTimer = setInterval(() => {
      void this.runPeriodicSnapshots(getDocForBoard);
    }, env.snapshotIntervalMs);

    this.compactionTimer = setInterval(() => {
      void this.runPeriodicCompaction();
    }, env.compactionIntervalMs);
  }

  async runSnapshotJob(
    boardId: string,
    ydoc: Y.Doc,
    options: { createAutoVersion?: boolean; createdById?: string; label?: string } = {}
  ): Promise<void> {
    if (this.inFlightBoards.has(boardId)) return;
    this.inFlightBoards.add(boardId);
    this.stats.activeLocks = this.inFlightBoards.size;

    let attempt = 0;
    const maxAttempts = 3;
    while (attempt < maxAttempts) {
      try {
        const res = await createSnapshot(boardId, ydoc, {
          metadata: { source: options.createAutoVersion ? 'auto-version' : 'background-worker' },
        });
        if (res.deduplicated) {
          this.stats.snapshotsDeduplicated += 1;
        } else {
          this.stats.snapshotsCreated += 1;
          if (options.createAutoVersion && options.createdById) {
            await prisma.boardVersion.create({
              data: {
                boardId,
                snapshotId: res.snapshot.id,
                createdById: options.createdById,
                label: options.label || `Auto-checkpoint`,
                kind: 'AUTO',
              },
            });
          }
        }
        break;
      } catch (err) {
        attempt += 1;
        if (attempt >= maxAttempts) {
          this.stats.failures += 1;
          if (env.nodeEnv !== 'test') {
            console.error(`[Worker] Snapshot job failed for ${boardId}:`, err);
          }
        } else {
          await new Promise((r) => setTimeout(r, 100 * attempt));
        }
      }
    }

    this.inFlightBoards.delete(boardId);
    this.stats.activeLocks = this.inFlightBoards.size;
  }

  async runCompactionJob(boardId: string): Promise<number> {
    if (this.inFlightBoards.has(boardId)) return 0;
    this.inFlightBoards.add(boardId);
    this.stats.activeLocks = this.inFlightBoards.size;

    try {
      const { deletedCount } = await compactBoardUpdates(boardId);
      this.stats.compactionsRun += 1;
      this.stats.updatesCompacted += deletedCount;
      return deletedCount;
    } catch (err) {
      this.stats.failures += 1;
      if (env.nodeEnv !== 'test') {
        console.error(`[Worker] Compaction job failed for ${boardId}:`, err);
      }
      return 0;
    } finally {
      this.inFlightBoards.delete(boardId);
      this.stats.activeLocks = this.inFlightBoards.size;
    }
  }

  private async runPeriodicSnapshots(
    getDocForBoard: (boardId: string) => Y.Doc | undefined
  ): Promise<void> {
    const recentBoards = await prisma.board.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 25,
      select: { id: true },
    });

    for (const b of recentBoards) {
      const ydoc = getDocForBoard(b.id);
      if (ydoc) {
        await this.runSnapshotJob(b.id, ydoc);
      }
    }
  }

  private async runPeriodicCompaction(): Promise<void> {
    const boardsWithUpdates = await prisma.boardUpdate.findMany({
      distinct: ['boardId'],
      select: { boardId: true },
      take: 50,
    });

    for (const b of boardsWithUpdates) {
      await this.runCompactionJob(b.boardId);
    }
  }

  getStatus(): WorkerJobStats {
    return { ...this.stats };
  }

  async shutdown(): Promise<void> {
    if (this.snapshotTimer) {
      clearInterval(this.snapshotTimer);
      this.snapshotTimer = null;
    }
    if (this.compactionTimer) {
      clearInterval(this.compactionTimer);
      this.compactionTimer = null;
    }
  }
}

export const backgroundWorker = new BackgroundPersistenceWorker();
