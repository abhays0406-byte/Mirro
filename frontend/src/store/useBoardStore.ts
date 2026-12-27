import { create } from 'zustand';
import type { Role, User } from '../types';
import type {
  BoardObject,
  BoardObjectStyle,
  BoardObjectType,
  HistoryCommand,
  ToolType,
} from '../types/board';
import { RestBoardPersistenceAdapter, type BoardPersistenceAdapter } from './boardAdapter';
import { YjsBoardPersistenceAdapter } from './yjsBoardAdapter';

const MAX_HISTORY = 100;

export const STICKY_COLORS = [
  '#FEF08A', // Warm Yellow
  '#BBF7D0', // Mint Green
  '#BFDBFE', // Sky Blue
  '#FBCFE8', // Rose Pink
  '#DDD6FE', // Lavender
  '#FED7AA', // Peach
];

export const DEFAULT_OBJECT_CONFIG: Record<
  BoardObjectType,
  { w: number; h: number; text: string; style: BoardObjectStyle }
> = {
  sticky: {
    w: 220,
    h: 180,
    text: 'New sticky note',
    style: {
      fill: '#FEF08A',
      stroke: '#EAB308',
      strokeWidth: 0,
      fontSize: 16,
      fontWeight: 'normal',
      textAlign: 'left',
      textColor: '#1E293B',
      opacity: 1,
      cornerRadius: 8,
    },
  },
  rectangle: {
    w: 220,
    h: 140,
    text: '',
    style: {
      fill: '#EEF2FF',
      stroke: '#4F46E5',
      strokeWidth: 2,
      fontSize: 15,
      fontWeight: 'normal',
      textAlign: 'center',
      textColor: '#1E293B',
      opacity: 1,
      cornerRadius: 10,
    },
  },
  ellipse: {
    w: 180,
    h: 140,
    text: '',
    style: {
      fill: '#ECFDF5',
      stroke: '#10B981',
      strokeWidth: 2,
      fontSize: 15,
      fontWeight: 'normal',
      textAlign: 'center',
      textColor: '#1E293B',
      opacity: 1,
    },
  },
  text: {
    w: 220,
    h: 48,
    text: 'Double-click to edit',
    style: {
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      fontSize: 20,
      fontWeight: 'bold',
      textAlign: 'left',
      textColor: '#0F172A',
      opacity: 1,
    },
  },
  connector: {
    w: 160,
    h: 0,
    text: '',
    style: {
      stroke: '#475569',
      strokeWidth: 2.5,
      opacity: 1,
      arrowEnd: true,
      startObjectId: null,
      endObjectId: null,
      endX: 160,
      endY: 0,
    },
  },
  frame: {
    w: 480,
    h: 340,
    text: 'Frame',
    style: {
      fill: '#FFFFFF',
      stroke: '#94A3B8',
      strokeWidth: 1.5,
      fontSize: 14,
      fontWeight: 'bold',
      textColor: '#334155',
      opacity: 0.9,
      cornerRadius: 12,
    },
  },
};

function sortIdsByZIndex(objects: Record<string, BoardObject>): string[] {
  return Object.values(objects)
    .sort((a, b) => a.zIndex - b.zIndex || a.createdAt.localeCompare(b.createdAt))
    .map((o) => o.id);
}

function getObjectCenter(obj: BoardObject): { cx: number; cy: number } {
  return { cx: obj.x + obj.w / 2, cy: obj.y + obj.h / 2 };
}

function isPointInsideFrame(px: number, py: number, frame: BoardObject): boolean {
  return (
    px >= frame.x &&
    px <= frame.x + frame.w &&
    py >= frame.y &&
    py <= frame.y + frame.h
  );
}

interface BoardStoreState {
  boardId: string | null;
  canEdit: boolean;
  objects: Record<string, BoardObject>;
  order: string[];
  selectedIds: string[];
  highlightedObjectId: string | null;
  activeTool: ToolType;
  editingObjectId: string | null;
  viewport: { x: number; y: number; scale: number };
  theme: 'light' | 'dark';
  showGrid: boolean;
  snapToGrid: boolean;
  gridSize: number;
  syncStatus: 'saved' | 'saving' | 'error';
  undoStack: HistoryCommand[];
  redoStack: HistoryCommand[];
  yjsCanUndo: boolean;
  yjsCanRedo: boolean;
  clipboard: BoardObject[];
  adapter: BoardPersistenceAdapter | null;

  initBoard: (
    boardId: string,
    objects: BoardObject[],
    canEdit: boolean,
    realtimeUser?: { user: User; role: Role }
  ) => void;
  applyRemoteObjects: (objects: BoardObject[]) => void;
  updateCursorPresence: (cursor: { x: number; y: number } | null) => void;
  disposeBoard: () => void;
  setCanEdit: (canEdit: boolean) => void;
  setTool: (tool: ToolType) => void;
  setSelectedIds: (ids: string[]) => void;
  focusObject: (objectId: string, stageWidth: number, stageHeight: number) => boolean;
  setEditingObjectId: (id: string | null) => void;
  setViewport: (viewport: { x: number; y: number; scale: number }) => void;
  setTheme: (theme: 'light' | 'dark') => void;
  toggleGrid: () => void;
  toggleSnapToGrid: () => void;
  setSyncStatus: (status: 'saved' | 'saving' | 'error') => void;

  createObject: (
    type: BoardObjectType,
    x: number,
    y: number,
    overrides?: Partial<BoardObject>
  ) => BoardObject | null;
  updateObjects: (
    updates: Array<{ id: string; changes: Partial<BoardObject> }>,
    options?: { recordHistory?: boolean; label?: string }
  ) => void;
  applyAIOperation: (
    creates: Array<Omit<BoardObject, 'boardId' | 'createdAt' | 'updatedAt'>>,
    updates?: Array<{ id: string; changes: Partial<BoardObject> }>
  ) => string[];
  deleteSelected: () => void;
  duplicateSelected: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  bringForward: () => void;
  sendBackward: () => void;
  undo: () => void;
  redo: () => void;
  fitToScreen: (stageWidth: number, stageHeight: number) => void;
  zoomBy: (factor: number, center?: { x: number; y: number }) => void;
  resetZoom: (stageWidth: number, stageHeight: number) => void;
  flushSync: () => Promise<void>;
}

export const useBoardStore = create<BoardStoreState>((set, get) => ({
  boardId: null,
  canEdit: false,
  objects: {},
  order: [],
  selectedIds: [],
  highlightedObjectId: null,
  activeTool: 'select',
  editingObjectId: null,
  viewport: { x: 0, y: 0, scale: 1 },
  theme: 'light',
  showGrid: true,
  snapToGrid: false,
  gridSize: 20,
  syncStatus: 'saved',
  undoStack: [],
  redoStack: [],
  yjsCanUndo: false,
  yjsCanRedo: false,
  clipboard: [],
  adapter: null,

  initBoard: (boardId, initialObjects, canEdit, realtimeUser) => {
    const prevAdapter = get().adapter;
    prevAdapter?.dispose();

    let adapter: BoardPersistenceAdapter;
    if (realtimeUser) {
      const yjsAdapter = new YjsBoardPersistenceAdapter(
        boardId,
        realtimeUser.user,
        realtimeUser.role,
        {
          onRemoteObjects: (objs) => {
            get().applyRemoteObjects(objs);
          },
          onUndoRedoChange: (canUndo, canRedo) => {
            set({ yjsCanUndo: canUndo, yjsCanRedo: canRedo });
          },
          onSyncStatusChange: (status) => {
            set({ syncStatus: status });
          },
        }
      );
      yjsAdapter.seedIfEmpty(initialObjects);
      adapter = yjsAdapter;
    } else {
      adapter = new RestBoardPersistenceAdapter((status) => {
        set({ syncStatus: status });
      });
    }

    const map: Record<string, BoardObject> = {};
    for (const obj of initialObjects) {
      map[obj.id] = obj;
    }

    set({
      boardId,
      canEdit,
      objects: map,
      order: sortIdsByZIndex(map),
      selectedIds: [],
      editingObjectId: null,
      activeTool: 'select',
      undoStack: [],
      redoStack: [],
      yjsCanUndo: false,
      yjsCanRedo: false,
      syncStatus: 'saved',
      adapter,
    });
  },

  applyRemoteObjects: (remoteList) => {
    const map: Record<string, BoardObject> = {};
    for (const obj of remoteList) {
      map[obj.id] = obj;
    }
    set((state) => ({
      objects: map,
      order: sortIdsByZIndex(map),
      selectedIds: state.selectedIds.filter((id) => Boolean(map[id])),
    }));
  },

  updateCursorPresence: (cursor) => {
    const adapter = get().adapter;
    if (adapter instanceof YjsBoardPersistenceAdapter) {
      adapter.updateCursor(cursor);
    }
  },

  disposeBoard: () => {
    get().adapter?.dispose();
    set({
      boardId: null,
      objects: {},
      order: [],
      selectedIds: [],
      editingObjectId: null,
      adapter: null,
    });
  },

  setCanEdit: (canEdit) => set({ canEdit }),
  setTool: (activeTool) => set({ activeTool }),
  setSelectedIds: (selectedIds) => {
    set({ selectedIds });
    const adapter = get().adapter;
    if (adapter instanceof YjsBoardPersistenceAdapter) {
      adapter.updateSelection(selectedIds);
    }
  },
  focusObject: (objectId, stageWidth, stageHeight) => {
    const obj = get().objects[objectId];
    if (!obj) return false;
    const scale = Math.max(0.75, Math.min(1.25, get().viewport.scale));
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    set({
      viewport: {
        scale,
        x: stageWidth / 2 - cx * scale,
        y: stageHeight / 2 - cy * scale,
      },
      selectedIds: [objectId],
      highlightedObjectId: objectId,
    });
    setTimeout(() => {
      if (get().highlightedObjectId === objectId) {
        set({ highlightedObjectId: null });
      }
    }, 2200);
    return true;
  },
  setEditingObjectId: (editingObjectId) => set({ editingObjectId }),
  setViewport: (viewport) => set({ viewport }),
  setTheme: (theme) => set({ theme }),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleSnapToGrid: () => set((s) => ({ snapToGrid: !s.snapToGrid })),
  setSyncStatus: (syncStatus) => set({ syncStatus }),

  createObject: (type, rawX, rawY, overrides = {}) => {
    const state = get();
    if (!state.canEdit || !state.boardId) return null;

    const defaults = DEFAULT_OBJECT_CONFIG[type];
    const snap = (v: number) =>
      state.snapToGrid ? Math.round(v / state.gridSize) * state.gridSize : v;

    const x = snap(rawX);
    const y = snap(rawY);
    const maxZ = state.order.reduce((max, id) => {
      const z = state.objects[id]?.zIndex ?? 0;
      return z > max ? z : max;
    }, 0);

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const newObj: BoardObject = {
      id,
      boardId: state.boardId,
      type,
      x,
      y,
      w: overrides.w ?? defaults.w,
      h: overrides.h ?? defaults.h,
      text: overrides.text ?? defaults.text,
      zIndex: type === 'frame' ? Math.min(0, ...state.order.map((oid) => state.objects[oid]?.zIndex ?? 0)) - 1 : maxZ + 1,
      style: { ...defaults.style, ...(overrides.style || {}) },
      createdAt: now,
      updatedAt: now,
    };

    if (type === 'connector' && newObj.style.endX === undefined) {
      newObj.style.endX = x + newObj.w;
      newObj.style.endY = y + newObj.h;
    }

    const nextObjects = { ...state.objects, [id]: newObj };
    const cmd: HistoryCommand = {
      label: `Create ${type}`,
      before: { [id]: null },
      after: { [id]: newObj },
    };

    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      selectedIds: [id],
      activeTool: 'select',
      undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), cmd],
      redoStack: [],
    });

    state.adapter?.queueCreate(state.boardId, newObj);
    return newObj;
  },

  updateObjects: (updates, options = { recordHistory: true, label: 'Update objects' }) => {
    const state = get();
    if (!state.canEdit || !state.boardId || updates.length === 0) return;

    const nextObjects = { ...state.objects };
    const beforeMap: Record<string, BoardObject | null> = {};
    const afterMap: Record<string, BoardObject | null> = {};
    const now = new Date().toISOString();

    const movedIds = new Set<string>();

    // Apply direct updates
    for (const { id, changes } of updates) {
      const prev = nextObjects[id];
      if (!prev) continue;
      if (!beforeMap[id]) beforeMap[id] = prev;

      const updated: BoardObject = {
        ...prev,
        ...changes,
        style: changes.style ? { ...prev.style, ...changes.style } : prev.style,
        updatedAt: now,
      };
      nextObjects[id] = updated;
      afterMap[id] = updated;

      if (prev.x !== updated.x || prev.y !== updated.y || prev.w !== updated.w || prev.h !== updated.h) {
        movedIds.add(id);
      }

      // If a frame moved, move objects inside it that weren't explicitly updated
      if (prev.type === 'frame' && (prev.x !== updated.x || prev.y !== updated.y)) {
        const dx = updated.x - prev.x;
        const dy = updated.y - prev.y;
        for (const candidate of Object.values(state.objects)) {
          if (candidate.id === id || candidate.type === 'frame' || candidate.type === 'connector') {
            continue;
          }
          if (updates.some((u) => u.id === candidate.id)) continue;
          const { cx, cy } = getObjectCenter(candidate);
          if (isPointInsideFrame(cx, cy, prev)) {
            beforeMap[candidate.id] = candidate;
            const movedChild: BoardObject = {
              ...candidate,
              x: candidate.x + dx,
              y: candidate.y + dy,
              updatedAt: now,
            };
            nextObjects[candidate.id] = movedChild;
            afterMap[candidate.id] = movedChild;
            movedIds.add(candidate.id);
          }
        }
      }
    }

    // Update any connectors bound to moved objects
    if (movedIds.size > 0) {
      for (const candidate of Object.values(nextObjects)) {
        if (candidate.type !== 'connector') continue;
        const startId = candidate.style.startObjectId;
        const endId = candidate.style.endObjectId;
        if ((startId && movedIds.has(startId)) || (endId && movedIds.has(endId))) {
          if (!beforeMap[candidate.id]) beforeMap[candidate.id] = state.objects[candidate.id];

          let newX = candidate.x;
          let newY = candidate.y;
          let newEndX = candidate.style.endX ?? candidate.x + candidate.w;
          let newEndY = candidate.style.endY ?? candidate.y + candidate.h;

          if (startId && nextObjects[startId]) {
            const c = getObjectCenter(nextObjects[startId]);
            newX = c.cx;
            newY = c.cy;
          }
          if (endId && nextObjects[endId]) {
            const c = getObjectCenter(nextObjects[endId]);
            newEndX = c.cx;
            newEndY = c.cy;
          }

          const updatedConn: BoardObject = {
            ...candidate,
            x: newX,
            y: newY,
            w: newEndX - newX,
            h: newEndY - newY,
            style: {
              ...candidate.style,
              endX: newEndX,
              endY: newEndY,
            },
            updatedAt: now,
          };
          nextObjects[candidate.id] = updatedConn;
          afterMap[candidate.id] = updatedConn;
        }
      }
    }

    const recordHistory = options.recordHistory !== false;
    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      ...(recordHistory
        ? {
            undoStack: [
              ...state.undoStack.slice(-(MAX_HISTORY - 1)),
              { label: options.label || 'Update', before: beforeMap, after: afterMap },
            ],
            redoStack: [],
          }
        : {}),
    });

    for (const [id, obj] of Object.entries(afterMap)) {
      if (obj) {
        state.adapter?.queueUpdate(state.boardId, id, obj);
      }
    }
  },

  applyAIOperation: (creates, updates = []) => {
    const state = get();
    if (!state.canEdit || !state.boardId) return [];

    const now = new Date().toISOString();
    const nextObjects = { ...state.objects };
    const createdFull: BoardObject[] = [];
    const createdIds: string[] = [];

    for (const item of creates) {
      const full: BoardObject = {
        ...item,
        boardId: state.boardId,
        createdAt: now,
        updatedAt: now,
      };
      nextObjects[full.id] = full;
      createdFull.push(full);
      createdIds.push(full.id);
    }

    const normalizedUpdates = updates.map(({ id, changes }) => {
      const prev = nextObjects[id];
      if (prev) {
        nextObjects[id] = {
          ...prev,
          ...changes,
          style: changes.style ? { ...prev.style, ...changes.style } : prev.style,
          updatedAt: now,
        };
      }
      return { id, changes: { ...changes, updatedAt: now } };
    });

    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      selectedIds: createdIds.length > 0 ? createdIds : state.selectedIds,
    });

    if (state.adapter instanceof YjsBoardPersistenceAdapter) {
      state.adapter.applyBatch(createdFull, normalizedUpdates);
    } else if (state.adapter) {
      for (const obj of createdFull) {
        state.adapter.queueCreate(state.boardId, obj);
      }
      for (const u of normalizedUpdates) {
        state.adapter.queueUpdate(state.boardId, u.id, u.changes);
      }
    }

    return createdIds;
  },

  deleteSelected: () => {
    const state = get();
    if (!state.canEdit || !state.boardId || state.selectedIds.length === 0) return;

    const nextObjects = { ...state.objects };
    const before: Record<string, BoardObject | null> = {};
    const after: Record<string, BoardObject | null> = {};

    for (const id of state.selectedIds) {
      if (nextObjects[id]) {
        before[id] = nextObjects[id];
        after[id] = null;
        delete nextObjects[id];
        state.adapter?.queueDelete(state.boardId, id);
      }
    }

    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      selectedIds: [],
      editingObjectId: null,
      undoStack: [
        ...state.undoStack.slice(-(MAX_HISTORY - 1)),
        { label: 'Delete objects', before, after },
      ],
      redoStack: [],
    });
  },

  copySelected: () => {
    const state = get();
    const copied = state.selectedIds
      .map((id) => state.objects[id])
      .filter((o): o is BoardObject => Boolean(o));
    if (copied.length > 0) {
      set({ clipboard: copied });
    }
  },

  pasteClipboard: () => {
    const state = get();
    if (!state.canEdit || !state.boardId || state.clipboard.length === 0) return;

    const nextObjects = { ...state.objects };
    const before: Record<string, BoardObject | null> = {};
    const after: Record<string, BoardObject | null> = {};
    const newIds: string[] = [];
    const now = new Date().toISOString();

    let maxZ = state.order.reduce((m, id) => Math.max(m, state.objects[id]?.zIndex ?? 0), 0);

    for (const src of state.clipboard) {
      const id = crypto.randomUUID();
      maxZ += 1;
      const cloned: BoardObject = {
        ...src,
        id,
        boardId: state.boardId,
        x: src.x + 28,
        y: src.y + 28,
        zIndex: maxZ,
        style: {
          ...src.style,
          ...(src.type === 'connector'
            ? {
                startObjectId: null,
                endObjectId: null,
                endX: (src.style.endX ?? src.x + src.w) + 28,
                endY: (src.style.endY ?? src.y + src.h) + 28,
              }
            : {}),
        },
        createdAt: now,
        updatedAt: now,
      };
      nextObjects[id] = cloned;
      before[id] = null;
      after[id] = cloned;
      newIds.push(id);
      state.adapter?.queueCreate(state.boardId, cloned);
    }

    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      selectedIds: newIds,
      clipboard: newIds.map((id) => nextObjects[id]),
      undoStack: [
        ...state.undoStack.slice(-(MAX_HISTORY - 1)),
        { label: 'Paste objects', before, after },
      ],
      redoStack: [],
    });
  },

  duplicateSelected: () => {
    const state = get();
    if (!state.canEdit || state.selectedIds.length === 0) return;
    state.copySelected();
    state.pasteClipboard();
  },

  bringForward: () => {
    const state = get();
    if (!state.canEdit || state.selectedIds.length === 0) return;
    const maxZ = state.order.reduce((m, id) => Math.max(m, state.objects[id]?.zIndex ?? 0), 0);
    const updates = state.selectedIds.map((id, idx) => ({
      id,
      changes: { zIndex: maxZ + 1 + idx },
    }));
    state.updateObjects(updates, { label: 'Bring forward' });
  },

  sendBackward: () => {
    const state = get();
    if (!state.canEdit || state.selectedIds.length === 0) return;
    const minZ = state.order.reduce((m, id) => Math.min(m, state.objects[id]?.zIndex ?? 0), 0);
    const updates = state.selectedIds.map((id, idx) => ({
      id,
      changes: { zIndex: minZ - 1 - idx },
    }));
    state.updateObjects(updates, { label: 'Send backward' });
  },

  undo: () => {
    const state = get();
    if (!state.canEdit || !state.boardId) return;
    if (state.adapter instanceof YjsBoardPersistenceAdapter) {
      state.adapter.undo();
      return;
    }
    if (state.undoStack.length === 0) return;

    const cmd = state.undoStack[state.undoStack.length - 1];
    const nextObjects = { ...state.objects };

    for (const [id, prevObj] of Object.entries(cmd.before)) {
      const afterObj = cmd.after[id];
      if (prevObj === null) {
        delete nextObjects[id];
        state.adapter?.queueDelete(state.boardId, id);
      } else if (afterObj === null) {
        nextObjects[id] = prevObj;
        state.adapter?.queueCreate(state.boardId, prevObj);
      } else {
        nextObjects[id] = prevObj;
        state.adapter?.queueUpdate(state.boardId, id, prevObj);
      }
    }

    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      selectedIds: [],
      editingObjectId: null,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, cmd],
    });
  },

  redo: () => {
    const state = get();
    if (!state.canEdit || !state.boardId) return;
    if (state.adapter instanceof YjsBoardPersistenceAdapter) {
      state.adapter.redo();
      return;
    }
    if (state.redoStack.length === 0) return;

    const cmd = state.redoStack[state.redoStack.length - 1];
    const nextObjects = { ...state.objects };

    for (const [id, nextObj] of Object.entries(cmd.after)) {
      const beforeObj = cmd.before[id];
      if (nextObj === null) {
        delete nextObjects[id];
        state.adapter?.queueDelete(state.boardId, id);
      } else if (beforeObj === null) {
        nextObjects[id] = nextObj;
        state.adapter?.queueCreate(state.boardId, nextObj);
      } else {
        nextObjects[id] = nextObj;
        state.adapter?.queueUpdate(state.boardId, id, nextObj);
      }
    }

    set({
      objects: nextObjects,
      order: sortIdsByZIndex(nextObjects),
      selectedIds: [],
      editingObjectId: null,
      undoStack: [...state.undoStack, cmd],
      redoStack: state.redoStack.slice(0, -1),
    });
  },

  fitToScreen: (stageWidth, stageHeight) => {
    const state = get();
    const list = Object.values(state.objects);
    if (list.length === 0) {
      set({ viewport: { x: 0, y: 0, scale: 1 } });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const obj of list) {
      if (obj.type === 'connector') {
        const ex = obj.style.endX ?? obj.x + obj.w;
        const ey = obj.style.endY ?? obj.y + obj.h;
        minX = Math.min(minX, obj.x, ex);
        minY = Math.min(minY, obj.y, ey);
        maxX = Math.max(maxX, obj.x, ex);
        maxY = Math.max(maxY, obj.y, ey);
      } else {
        minX = Math.min(minX, obj.x);
        minY = Math.min(minY, obj.y);
        maxX = Math.max(maxX, obj.x + obj.w);
        maxY = Math.max(maxY, obj.y + obj.h);
      }
    }

    const padding = 100;
    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const scale = Math.min(
      1.5,
      Math.max(0.15, Math.min((stageWidth - padding * 2) / contentW, (stageHeight - padding * 2) / contentH))
    );

    const x = stageWidth / 2 - ((minX + maxX) / 2) * scale;
    const y = stageHeight / 2 - ((minY + maxY) / 2) * scale;

    set({ viewport: { x, y, scale } });
  },

  zoomBy: (factor, center) => {
    const state = get();
    const oldScale = state.viewport.scale;
    const newScale = Math.min(4, Math.max(0.1, oldScale * factor));
    const cx = center?.x ?? window.innerWidth / 2;
    const cy = center?.y ?? window.innerHeight / 2;

    const mousePointTo = {
      x: (cx - state.viewport.x) / oldScale,
      y: (cy - state.viewport.y) / oldScale,
    };

    set({
      viewport: {
        scale: newScale,
        x: cx - mousePointTo.x * newScale,
        y: cy - mousePointTo.y * newScale,
      },
    });
  },

  resetZoom: (stageWidth, stageHeight) => {
    const state = get();
    const cx = stageWidth / 2;
    const cy = stageHeight / 2;
    const worldCenterX = (cx - state.viewport.x) / state.viewport.scale;
    const worldCenterY = (cy - state.viewport.y) / state.viewport.scale;

    set({
      viewport: {
        scale: 1,
        x: cx - worldCenterX,
        y: cy - worldCenterY,
      },
    });
  },

  flushSync: async () => {
    const state = get();
    if (state.boardId && state.adapter) {
      await state.adapter.flush(state.boardId);
    }
  },
}));
