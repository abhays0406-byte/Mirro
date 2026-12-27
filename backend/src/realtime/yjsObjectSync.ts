import * as Y from 'yjs';

export interface SyncedBoardObject {
  id: string;
  boardId: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  zIndex: number;
  style: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export function getObjectsMap(ydoc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return ydoc.getMap<Y.Map<unknown>>('objects');
}

export function writeObjectToYMap(
  ydoc: Y.Doc,
  obj: SyncedBoardObject,
  origin: unknown = 'local'
): void {
  ydoc.transact(() => {
    const objectsMap = getObjectsMap(ydoc);
    let objMap = objectsMap.get(obj.id);
    if (!objMap) {
      objMap = new Y.Map<unknown>();
      objectsMap.set(obj.id, objMap);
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
  }, origin);
}

export function updateObjectInYMap(
  ydoc: Y.Doc,
  id: string,
  patch: Partial<SyncedBoardObject>,
  origin: unknown = 'local'
): void {
  ydoc.transact(() => {
    const objectsMap = getObjectsMap(ydoc);
    const objMap = objectsMap.get(id);
    if (!objMap) return;

    if (patch.type !== undefined) objMap.set('type', patch.type);
    if (patch.x !== undefined) objMap.set('x', patch.x);
    if (patch.y !== undefined) objMap.set('y', patch.y);
    if (patch.w !== undefined) objMap.set('w', patch.w);
    if (patch.h !== undefined) objMap.set('h', patch.h);
    if (patch.text !== undefined) objMap.set('text', patch.text ?? '');
    if (patch.zIndex !== undefined) objMap.set('zIndex', patch.zIndex);
    if (patch.updatedAt !== undefined) objMap.set('updatedAt', patch.updatedAt);

    if (patch.style !== undefined) {
      let styleMap = objMap.get('style') as Y.Map<unknown> | undefined;
      if (!(styleMap instanceof Y.Map)) {
        styleMap = new Y.Map<unknown>();
        objMap.set('style', styleMap);
      }
      for (const [k, v] of Object.entries(patch.style)) {
        if (styleMap.get(k) !== v) {
          styleMap.set(k, v);
        }
      }
    }
  }, origin);
}

export function deleteObjectFromYMap(
  ydoc: Y.Doc,
  id: string,
  origin: unknown = 'local'
): void {
  ydoc.transact(() => {
    const objectsMap = getObjectsMap(ydoc);
    objectsMap.delete(id);
  }, origin);
}

export function yMapToBoardObject(
  objMap: Y.Map<unknown>,
  fallbackBoardId = ''
): SyncedBoardObject | null {
  const id = objMap.get('id');
  const type = objMap.get('type');
  if (typeof id !== 'string' || typeof type !== 'string') return null;

  const rawStyle = objMap.get('style');
  const style: Record<string, unknown> = {};
  if (rawStyle instanceof Y.Map) {
    rawStyle.forEach((val, key) => {
      style[key] = val;
    });
  } else if (rawStyle && typeof rawStyle === 'object') {
    Object.assign(style, rawStyle);
  }

  return {
    id,
    boardId: (objMap.get('boardId') as string) || fallbackBoardId,
    type,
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

export function readAllObjectsFromYDoc(
  ydoc: Y.Doc,
  fallbackBoardId = ''
): SyncedBoardObject[] {
  const objectsMap = getObjectsMap(ydoc);
  const result: SyncedBoardObject[] = [];
  objectsMap.forEach((objMap) => {
    if (objMap instanceof Y.Map) {
      const parsed = yMapToBoardObject(objMap, fallbackBoardId);
      if (parsed) result.push(parsed);
    }
  });
  return result.sort(
    (a, b) => a.zIndex - b.zIndex || a.createdAt.localeCompare(b.createdAt)
  );
}
