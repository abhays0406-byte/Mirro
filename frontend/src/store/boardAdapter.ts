import { api } from '../lib/api';
import type { BoardObject } from '../types/board';

export interface BatchSyncPayload {
  creates: BoardObject[];
  updates: Array<{ id: string; data: Partial<BoardObject> }>;
  deletes: string[];
}

/**
 * Abstraction layer for board object persistence.
 * In Module 3, a Yjs CRDT adapter can implement this same interface
 * without modifying canvas rendering or UI components.
 */
export interface BoardPersistenceAdapter {
  loadObjects(boardId: string): Promise<BoardObject[]>;
  queueCreate(boardId: string, obj: BoardObject): void;
  queueUpdate(boardId: string, id: string, data: Partial<BoardObject>): void;
  queueDelete(boardId: string, id: string): void;
  flush(boardId: string): Promise<void>;
  dispose(): void;
}

export class RestBoardPersistenceAdapter implements BoardPersistenceAdapter {
  private creates = new Map<string, BoardObject>();
  private updates = new Map<string, Partial<BoardObject>>();
  private deletes = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private onStatusChange?: (status: 'saved' | 'saving' | 'error') => void;
  private activeBoardId: string | null = null;

  constructor(onStatusChange?: (status: 'saved' | 'saving' | 'error') => void) {
    this.onStatusChange = onStatusChange;
  }

  async loadObjects(boardId: string): Promise<BoardObject[]> {
    const res = await api.boardObjects.list(boardId);
    return res.objects;
  }

  queueCreate(boardId: string, obj: BoardObject): void {
    this.activeBoardId = boardId;
    this.deletes.delete(obj.id);
    this.creates.set(obj.id, obj);
    this.scheduleFlush(boardId);
  }

  queueUpdate(boardId: string, id: string, data: Partial<BoardObject>): void {
    this.activeBoardId = boardId;
    if (this.creates.has(id)) {
      const existing = this.creates.get(id)!;
      this.creates.set(id, {
        ...existing,
        ...data,
        style: data.style ? { ...existing.style, ...data.style } : existing.style,
      });
    } else {
      const prev = this.updates.get(id) || {};
      this.updates.set(id, {
        ...prev,
        ...data,
        style: data.style ? { ...(prev.style || {}), ...data.style } : prev.style,
      });
    }
    this.scheduleFlush(boardId);
  }

  queueDelete(boardId: string, id: string): void {
    this.activeBoardId = boardId;
    if (this.creates.has(id)) {
      this.creates.delete(id);
      this.updates.delete(id);
    } else {
      this.updates.delete(id);
      this.deletes.add(id);
    }
    this.scheduleFlush(boardId);
  }

  private scheduleFlush(boardId: string): void {
    this.onStatusChange?.('saving');
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      void this.flush(boardId);
    }, 350);
  }

  async flush(boardId: string): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.creates.size === 0 && this.updates.size === 0 && this.deletes.size === 0) {
      this.onStatusChange?.('saved');
      return;
    }

    const createsBatch = Array.from(this.creates.values());
    const updatesBatch = Array.from(this.updates.entries()).map(([id, data]) => ({
      id,
      data,
    }));
    const deletesBatch = Array.from(this.deletes.values());

    this.creates.clear();
    this.updates.clear();
    this.deletes.clear();

    this.onStatusChange?.('saving');
    try {
      await api.boardObjects.batch(boardId, {
        creates: createsBatch,
        updates: updatesBatch,
        deletes: deletesBatch,
      });
      if (this.creates.size === 0 && this.updates.size === 0 && this.deletes.size === 0) {
        this.onStatusChange?.('saved');
      }
    } catch {
      this.onStatusChange?.('error');
    }
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.activeBoardId) {
      void this.flush(this.activeBoardId);
    }
  }
}
