import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { getStoredAccessToken } from '../lib/api';
import type { Role, User } from '../types';
import type { BoardObject, BoardObjectStyle } from '../types/board';
import type { BoardPersistenceAdapter } from './boardAdapter';
import { usePresenceStore, type RemoteCollaborator } from './usePresenceStore';

const LOCAL_ORIGIN = 'mirro-local-user';

const CURSOR_COLORS = [
  '#4F46E5', // Indigo
  '#0EA5E9', // Sky
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EC4899', // Pink
  '#8B5CF6', // Violet
  '#EF4444', // Rose
  '#14B8A6', // Teal
];

function getUserColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
}

function yMapToBoardObject(objMap: Y.Map<unknown>, fallbackBoardId: string): BoardObject | null {
  const id = objMap.get('id');
  const type = objMap.get('type');
  if (typeof id !== 'string' || typeof type !== 'string') return null;

  const rawStyle = objMap.get('style');
  const style: BoardObjectStyle = {};
  if (rawStyle instanceof Y.Map) {
    rawStyle.forEach((val, key) => {
      (style as Record<string, unknown>)[key] = val;
    });
  } else if (rawStyle && typeof rawStyle === 'object') {
    Object.assign(style, rawStyle);
  }

  return {
    id,
    boardId: (objMap.get('boardId') as string) || fallbackBoardId,
    type: type as BoardObject['type'],
    x: Number(objMap.get('x') ?? 0),
    y: Number(objMap.get('y') ?? 0),
    w: Number(objMap.get('w') ?? 100),
    h: Number(objMap.get('h') ?? 100),
    text: String(objMap.get('text') ?? ''),
    zIndex: Number(objMap.get('zIndex') ?? 0),
    style,
    createdAt: String(objMap.get('createdAt') ?? new Date().toISOString()),
    updatedAt: String(objMap.get('updatedAt') ?? new Date().toISOString()),
  };
}

export interface YjsAdapterCallbacks {
  onRemoteObjects: (objects: BoardObject[]) => void;
  onUndoRedoChange: (canUndo: boolean, canRedo: boolean) => void;
  onSyncStatusChange: (status: 'saved' | 'saving' | 'error') => void;
}

export class YjsBoardPersistenceAdapter implements BoardPersistenceAdapter {
  private boardId: string;
  private ydoc: Y.Doc;
  private objectsMap: Y.Map<Y.Map<unknown>>;
  private provider: WebsocketProvider;
  private indexeddb: IndexeddbPersistence;
  private undoManager: Y.UndoManager;
  private callbacks: YjsAdapterCallbacks;
  private lastCursorSent = 0;
  private disposed = false;

  constructor(
    boardId: string,
    user: User,
    role: Role,
    callbacks: YjsAdapterCallbacks
  ) {
    this.boardId = boardId;
    this.callbacks = callbacks;
    this.ydoc = new Y.Doc();
    this.objectsMap = this.ydoc.getMap<Y.Map<unknown>>('objects');

    // Offline IndexedDB persistence
    this.indexeddb = new IndexeddbPersistence(`mirro-board-${boardId}`, this.ydoc);

    // WebSocket provider
    const envWsBase = (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.replace(/\/$/, '');
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsOrigin = envWsBase || `${wsProtocol}//${window.location.host}`;
    const wsBaseUrl = `${wsOrigin}/ws/boards`;
    const token = getStoredAccessToken() || '';

    this.provider = new WebsocketProvider(wsBaseUrl, boardId, this.ydoc, {
      params: { token },
    });

    // Collaborative UndoManager tracking only local user mutations
    this.undoManager = new Y.UndoManager(this.objectsMap, {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 400,
    });

    const emitUndoRedo = () => {
      this.callbacks.onUndoRedoChange(
        this.undoManager.canUndo(),
        this.undoManager.canRedo()
      );
    };

    this.undoManager.on('stack-item-added', emitUndoRedo);
    this.undoManager.on('stack-item-popped', emitUndoRedo);

    // Observe Y.Doc changes (remote edits, IndexedDB hydration, Undo/Redo)
    this.objectsMap.observeDeep((_events, transaction) => {
      if (this.disposed) return;
      if (transaction.origin === LOCAL_ORIGIN) return;
      this.callbacks.onRemoteObjects(this.readAllObjects());
    });

    // Setup Awareness (Presence & Live Cursors)
    const color = getUserColor(user.id);
    this.provider.awareness.setLocalState({
      user: {
        id: user.id,
        name: user.name,
        avatar: user.avatar,
        role,
        color,
      },
      cursor: null,
      selection: [],
    });

    this.provider.awareness.on('change', () => {
      if (this.disposed) return;
      const localClientId = this.provider.awareness.clientID;
      const list: RemoteCollaborator[] = [];

      this.provider.awareness.getStates().forEach((state, clientId) => {
        if (clientId === localClientId) return;
        const u = state.user as
          | { id?: string; name?: string; avatar?: string | null; role?: Role; color?: string }
          | undefined;
        if (!u?.id) return;
        list.push({
          clientId,
          userId: u.id,
          name: u.name || 'Collaborator',
          avatar: u.avatar ?? null,
          role: u.role || 'VIEWER',
          color: u.color || '#4F46E5',
          cursor: (state.cursor as { x: number; y: number } | null) ?? null,
          selection: Array.isArray(state.selection) ? (state.selection as string[]) : [],
        });
      });

      usePresenceStore.getState().setCollaborators(list);
    });

    // Connection & Sync Status listeners
    this.provider.on('status', ({ status }: { status: 'connected' | 'connecting' | 'disconnected' }) => {
      if (this.disposed) return;
      const presence = usePresenceStore.getState();
      if (!navigator.onLine) {
        presence.setConnectionStatus('offline');
      } else if (status === 'connected') {
        presence.setConnectionStatus(this.provider.synced ? 'synced' : 'syncing');
        this.callbacks.onSyncStatusChange('saved');
      } else if (status === 'connecting') {
        presence.setConnectionStatus('reconnecting');
      } else {
        presence.setConnectionStatus('offline');
      }
    });

    this.provider.on('sync', (isSynced: boolean) => {
      if (this.disposed) return;
      usePresenceStore
        .getState()
        .setConnectionStatus(isSynced ? 'synced' : 'syncing');
      if (isSynced) {
        this.callbacks.onSyncStatusChange('saved');
        this.callbacks.onRemoteObjects(this.readAllObjects());
      }
    });

    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
  }

  private handleOnline = () => {
    usePresenceStore.getState().setConnectionStatus('reconnecting');
    this.provider.connect();
  };

  private handleOffline = () => {
    usePresenceStore.getState().setConnectionStatus('offline');
  };

  readAllObjects(): BoardObject[] {
    const result: BoardObject[] = [];
    this.objectsMap.forEach((objMap) => {
      if (objMap instanceof Y.Map) {
        const parsed = yMapToBoardObject(objMap, this.boardId);
        if (parsed) result.push(parsed);
      }
    });
    return result.sort(
      (a, b) => a.zIndex - b.zIndex || a.createdAt.localeCompare(b.createdAt)
    );
  }

  async loadObjects(): Promise<BoardObject[]> {
    await this.indexeddb.whenSynced;
    return this.readAllObjects();
  }

  seedIfEmpty(initialObjects: BoardObject[]): void {
    if (this.objectsMap.size > 0 || initialObjects.length === 0) return;
    this.ydoc.transact(() => {
      for (const obj of initialObjects) {
        this.writeObjectToYMap(obj);
      }
    }, 'seed-initial');
  }

  private writeObjectToYMap(obj: BoardObject): void {
    let objMap = this.objectsMap.get(obj.id);
    if (!objMap) {
      objMap = new Y.Map<unknown>();
      this.objectsMap.set(obj.id, objMap);
    }
    objMap.set('id', obj.id);
    objMap.set('boardId', obj.boardId);
    objMap.set('type', obj.type);
    objMap.set('x', obj.x);
    objMap.set('y', obj.y);
    objMap.set('w', obj.w);
    objMap.set('h', obj.h);
    objMap.set('text', obj.text ?? '');
    objMap.set('zIndex', obj.zIndex ?? 0);
    objMap.set('createdAt', obj.createdAt);
    objMap.set('updatedAt', obj.updatedAt);

    let styleMap = objMap.get('style') as Y.Map<unknown> | undefined;
    if (!(styleMap instanceof Y.Map)) {
      styleMap = new Y.Map<unknown>();
      objMap.set('style', styleMap);
    }
    for (const [k, v] of Object.entries(obj.style || {})) {
      if (styleMap.get(k) !== v) {
        styleMap.set(k, v);
      }
    }
  }

  queueCreate(_boardId: string, obj: BoardObject): void {
    this.ydoc.transact(() => {
      this.writeObjectToYMap(obj);
    }, LOCAL_ORIGIN);
    this.callbacks.onSyncStatusChange('saved');
  }

  queueUpdate(_boardId: string, id: string, data: Partial<BoardObject>): void {
    this.ydoc.transact(() => {
      const objMap = this.objectsMap.get(id);
      if (!objMap) return;

      if (data.type !== undefined) objMap.set('type', data.type);
      if (data.x !== undefined) objMap.set('x', data.x);
      if (data.y !== undefined) objMap.set('y', data.y);
      if (data.w !== undefined) objMap.set('w', data.w);
      if (data.h !== undefined) objMap.set('h', data.h);
      if (data.text !== undefined) objMap.set('text', data.text ?? '');
      if (data.zIndex !== undefined) objMap.set('zIndex', data.zIndex);
      if (data.updatedAt !== undefined) objMap.set('updatedAt', data.updatedAt);

      if (data.style !== undefined) {
        let styleMap = objMap.get('style') as Y.Map<unknown> | undefined;
        if (!(styleMap instanceof Y.Map)) {
          styleMap = new Y.Map<unknown>();
          objMap.set('style', styleMap);
        }
        for (const [k, v] of Object.entries(data.style)) {
          if (styleMap.get(k) !== v) {
            styleMap.set(k, v);
          }
        }
      }
    }, LOCAL_ORIGIN);
    this.callbacks.onSyncStatusChange('saved');
  }

  queueDelete(_boardId: string, id: string): void {
    this.ydoc.transact(() => {
      this.objectsMap.delete(id);
    }, LOCAL_ORIGIN);
    this.callbacks.onSyncStatusChange('saved');
  }

  /**
   * Executes multiple creates and updates in a single Yjs transaction
   * so the entire AI operation is a single atomic step in Y.UndoManager.
   */
  applyBatch(
    creates: BoardObject[],
    updates: Array<{ id: string; changes: Partial<BoardObject> }>
  ): void {
    this.ydoc.transact(() => {
      for (const obj of creates) {
        this.writeObjectToYMap(obj);
      }
      for (const { id, changes } of updates) {
        const objMap = this.objectsMap.get(id);
        if (!objMap) continue;
        if (changes.x !== undefined) objMap.set('x', changes.x);
        if (changes.y !== undefined) objMap.set('y', changes.y);
        if (changes.w !== undefined) objMap.set('w', changes.w);
        if (changes.h !== undefined) objMap.set('h', changes.h);
        if (changes.text !== undefined) objMap.set('text', changes.text ?? '');
        if (changes.zIndex !== undefined) objMap.set('zIndex', changes.zIndex);
        if (changes.updatedAt !== undefined) objMap.set('updatedAt', changes.updatedAt);
      }
    }, LOCAL_ORIGIN);
    this.callbacks.onSyncStatusChange('saved');
  }

  undo(): void {
    this.undoManager.undo();
  }

  redo(): void {
    this.undoManager.redo();
  }

  updateCursor(cursor: { x: number; y: number } | null): void {
    const now = performance.now();
    if (cursor !== null && now - this.lastCursorSent < 40) {
      return;
    }
    this.lastCursorSent = now;
    this.provider.awareness.setLocalStateField('cursor', cursor);
  }

  updateSelection(selection: string[]): void {
    this.provider.awareness.setLocalStateField('selection', selection);
  }

  async flush(): Promise<void> {
    // Yjs persists incrementally to IndexedDB and WebSocket in real time
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    this.undoManager.destroy();
    this.provider.awareness.setLocalState(null);
    this.provider.disconnect();
    this.provider.destroy();
    void this.indexeddb.destroy();
    this.ydoc.destroy();
    usePresenceStore.getState().reset();
  }
}
