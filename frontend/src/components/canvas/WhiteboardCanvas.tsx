import type Konva from 'konva';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Arrow, Layer, Rect, Stage, Transformer } from 'react-konva';
import { DEFAULT_OBJECT_CONFIG, useBoardStore } from '../../store/useBoardStore';
import type { BoardObjectType } from '../../types/board';
import { CanvasObjectItem } from './CanvasObjectItem';
import { RemoteCursorsLayer } from './RemoteCursorsLayer';

interface WhiteboardCanvasProps {
  stageRef: React.RefObject<Konva.Stage | null>;
  onDimensionsChange?: (dims: { width: number; height: number }) => void;
}

export function WhiteboardCanvas({ stageRef, onDimensionsChange }: WhiteboardCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const nodeMapRef = useRef<Map<string, Konva.Node>>(new Map());

  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  // Marquee selection box
  const [selectionBox, setSelectionBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const marqueeOriginRef = useRef<{ x: number; y: number } | null>(null);

  // Connector drag preview
  const [connectorDraft, setConnectorDraft] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    startObjectId: string | null;
  } | null>(null);

  const order = useBoardStore((s) => s.order);
  const objects = useBoardStore((s) => s.objects);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const activeTool = useBoardStore((s) => s.activeTool);
  const editingObjectId = useBoardStore((s) => s.editingObjectId);
  const viewport = useBoardStore((s) => s.viewport);
  const theme = useBoardStore((s) => s.theme);
  const showGrid = useBoardStore((s) => s.showGrid);
  const gridSize = useBoardStore((s) => s.gridSize);
  const canEdit = useBoardStore((s) => s.canEdit);

  const setSelectedIds = useBoardStore((s) => s.setSelectedIds);
  const setEditingObjectId = useBoardStore((s) => s.setEditingObjectId);
  const setViewport = useBoardStore((s) => s.setViewport);
  const createObject = useBoardStore((s) => s.createObject);
  const updateObjects = useBoardStore((s) => s.updateObjects);
  const updateCursorPresence = useBoardStore((s) => s.updateCursorPresence);

  // Inline text edit state
  const editingObj = editingObjectId ? objects[editingObjectId] : null;
  const [editTextValue, setEditTextValue] = useState('');

  useEffect(() => {
    if (editingObj) {
      setEditTextValue(editingObj.text || '');
    }
  }, [editingObj?.id]);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const dims = { width: el.clientWidth, height: el.clientHeight };
      setSize(dims);
      onDimensionsChange?.(dims);
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [onDimensionsChange]);

  // Track Space key for temporary hand panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isInputFocused(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Sync Konva Transformer with selectedIds (excluding connectors)
  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    const nodes = selectedIds
      .filter((id) => objects[id]?.type !== 'connector')
      .map((id) => nodeMapRef.current.get(id))
      .filter((n): n is Konva.Node => Boolean(n));
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, objects, order]);

  const registerNode = useCallback((id: string, node: Konva.Node | null) => {
    if (node) {
      nodeMapRef.current.set(id, node);
    } else {
      nodeMapRef.current.delete(id);
    }
  }, []);

  const toWorldCoords = useCallback(
    (pointer: { x: number; y: number }) => ({
      x: (pointer.x - viewport.x) / viewport.scale,
      y: (pointer.y - viewport.y) / viewport.scale,
    }),
    [viewport]
  );

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    // Trackpad pinch or Ctrl+Wheel zooms; regular wheel pans if shift/trackpad or zooms smoothly
    const scaleBy = 1.08;
    const oldScale = viewport.scale;
    const direction = e.evt.deltaY > 0 ? -1 : 1;
    const newScale = Math.min(4, Math.max(0.1, direction > 0 ? oldScale * scaleBy : oldScale / scaleBy));

    const mousePointTo = {
      x: (pointer.x - viewport.x) / oldScale,
      y: (pointer.y - viewport.y) / oldScale,
    };

    setViewport({
      scale: newScale,
      x: pointer.x - mousePointTo.x * newScale,
      y: pointer.y - mousePointTo.y * newScale,
    });
  };

  const findObjectAtPoint = (wx: number, wy: number): string | null => {
    for (let i = order.length - 1; i >= 0; i--) {
      const obj = objects[order[i]];
      if (!obj || obj.type === 'connector' || obj.type === 'frame') continue;
      if (wx >= obj.x && wx <= obj.x + obj.w && wy >= obj.y && wy <= obj.y + obj.h) {
        return obj.id;
      }
    }
    return null;
  };

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    // Panning via Hand tool, Space key, or Middle Mouse button
    if (activeTool === 'hand' || spacePressed || e.evt.button === 1) {
      setIsPanning(true);
      panOriginRef.current = {
        x: e.evt.clientX,
        y: e.evt.clientY,
        vx: viewport.x,
        vy: viewport.y,
      };
      return;
    }

    const clickedOnEmpty = e.target === stage;
    const world = toWorldCoords(pointer);

    if (activeTool === 'connector' && canEdit) {
      const hitId = findObjectAtPoint(world.x, world.y);
      const hitObj = hitId ? objects[hitId] : null;
      const sx = hitObj ? hitObj.x + hitObj.w / 2 : world.x;
      const sy = hitObj ? hitObj.y + hitObj.h / 2 : world.y;
      setConnectorDraft({
        x1: sx,
        y1: sy,
        x2: world.x,
        y2: world.y,
        startObjectId: hitId,
      });
      return;
    }

    if (activeTool !== 'select' && canEdit) {
      const type = activeTool as BoardObjectType;
      const defaults = DEFAULT_OBJECT_CONFIG[type];
      const created = createObject(type, world.x - defaults.w / 2, world.y - defaults.h / 2);
      if (created && (type === 'sticky' || type === 'text')) {
        setEditingObjectId(created.id);
      }
      return;
    }

    if (clickedOnEmpty) {
      if (!e.evt.shiftKey) {
        setSelectedIds([]);
      }
      setEditingObjectId(null);
      marqueeOriginRef.current = world;
      setSelectionBox({ x: world.x, y: world.y, w: 0, h: 0 });
    }
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (isPanning && panOriginRef.current) {
      const dx = e.evt.clientX - panOriginRef.current.x;
      const dy = e.evt.clientY - panOriginRef.current.y;
      setViewport({
        ...viewport,
        x: panOriginRef.current.vx + dx,
        y: panOriginRef.current.vy + dy,
      });
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const world = toWorldCoords(pointer);

    updateCursorPresence(world);

    if (connectorDraft) {
      setConnectorDraft((prev) => (prev ? { ...prev, x2: world.x, y2: world.y } : null));
      return;
    }

    if (marqueeOriginRef.current) {
      const ox = marqueeOriginRef.current.x;
      const oy = marqueeOriginRef.current.y;
      setSelectionBox({
        x: Math.min(ox, world.x),
        y: Math.min(oy, world.y),
        w: Math.abs(world.x - ox),
        h: Math.abs(world.y - oy),
      });
    }
  };

  const handleMouseUp = () => {
    if (isPanning) {
      setIsPanning(false);
      panOriginRef.current = null;
      return;
    }

    if (connectorDraft) {
      const dist = Math.hypot(
        connectorDraft.x2 - connectorDraft.x1,
        connectorDraft.y2 - connectorDraft.y1
      );
      const endHitId = findObjectAtPoint(connectorDraft.x2, connectorDraft.y2);
      const endObj = endHitId ? objects[endHitId] : null;
      const ex = endObj ? endObj.x + endObj.w / 2 : dist < 12 ? connectorDraft.x1 + 160 : connectorDraft.x2;
      const ey = endObj ? endObj.y + endObj.h / 2 : dist < 12 ? connectorDraft.y1 : connectorDraft.y2;

      createObject('connector', connectorDraft.x1, connectorDraft.y1, {
        w: ex - connectorDraft.x1,
        h: ey - connectorDraft.y1,
        style: {
          startObjectId: connectorDraft.startObjectId,
          endObjectId: endHitId,
          endX: ex,
          endY: ey,
          arrowEnd: true,
        },
      });
      setConnectorDraft(null);
      return;
    }

    if (marqueeOriginRef.current && selectionBox) {
      if (selectionBox.w > 4 || selectionBox.h > 4) {
        const hitIds = order.filter((id) => {
          const obj = objects[id];
          if (!obj || obj.type === 'connector') return false;
          return (
            obj.x < selectionBox.x + selectionBox.w &&
            obj.x + obj.w > selectionBox.x &&
            obj.y < selectionBox.y + selectionBox.h &&
            obj.y + obj.h > selectionBox.y
          );
        });
        setSelectedIds(hitIds);
      }
      marqueeOriginRef.current = null;
      setSelectionBox(null);
    }
  };

  const commitTextEdit = () => {
    if (!editingObj) return;
    if (editTextValue !== editingObj.text) {
      updateObjects([{ id: editingObj.id, changes: { text: editTextValue } }], {
        label: 'Edit text',
      });
    }
    setEditingObjectId(null);
  };

  const handleSelectObject = useCallback(
    (id: string, shiftKey: boolean) => {
      if (activeTool !== 'select') return;
      if (shiftKey) {
        setSelectedIds(
          selectedIds.includes(id)
            ? selectedIds.filter((x) => x !== id)
            : [...selectedIds, id]
        );
      } else {
        setSelectedIds([id]);
      }
    },
    [activeTool, selectedIds, setSelectedIds]
  );

  // Adaptive CSS dot grid
  const scaledGrid = Math.max(8, gridSize * viewport.scale);
  const dotColor = theme === 'dark' ? 'rgba(148, 163, 184, 0.2)' : 'rgba(148, 163, 184, 0.45)';
  const bgColor = theme === 'dark' ? '#0F172A' : '#F8FAFC';

  const cursorClass =
    isPanning || activeTool === 'hand' || spacePressed
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : activeTool !== 'select'
        ? 'cursor-crosshair'
        : 'cursor-default';

  return (
    <div
      ref={containerRef}
      onMouseLeave={() => updateCursorPresence(null)}
      className={`relative h-full w-full overflow-hidden select-none ${cursorClass}`}
      style={{
        backgroundColor: bgColor,
        backgroundImage: showGrid
          ? `radial-gradient(${dotColor} 1.25px, transparent 1.25px)`
          : 'none',
        backgroundSize: `${scaledGrid}px ${scaledGrid}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={viewport.x}
        y={viewport.y}
        scaleX={viewport.scale}
        scaleY={viewport.scale}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        <Layer>
          {order.map((id) => (
            <CanvasObjectItem
              key={id}
              id={id}
              isSelected={selectedIds.includes(id)}
              isEditing={editingObjectId === id}
              canEdit={canEdit}
              isSelectTool={activeTool === 'select' && !spacePressed}
              theme={theme}
              registerNode={registerNode}
              onSelect={handleSelectObject}
              onStartEdit={setEditingObjectId}
            />
          ))}
        </Layer>

        <Layer>
          {canEdit && (
            <Transformer
              ref={transformerRef}
              rotateEnabled={false}
              borderStroke="#4F46E5"
              anchorStroke="#4F46E5"
              anchorFill="#FFFFFF"
              anchorSize={8}
              anchorCornerRadius={2}
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 24 || newBox.height < 24) return oldBox;
                return newBox;
              }}
            />
          )}

          {selectionBox && (
            <Rect
              x={selectionBox.x}
              y={selectionBox.y}
              width={selectionBox.w}
              height={selectionBox.h}
              fill="rgba(79, 70, 229, 0.08)"
              stroke="#4F46E5"
              strokeWidth={1 / viewport.scale}
              dash={[4 / viewport.scale, 4 / viewport.scale]}
            />
          )}

          {connectorDraft && (
            <Arrow
              points={[
                connectorDraft.x1,
                connectorDraft.y1,
                connectorDraft.x2,
                connectorDraft.y2,
              ]}
              stroke="#4F46E5"
              fill="#4F46E5"
              strokeWidth={2.5}
              pointerLength={10}
              pointerWidth={10}
            />
          )}
        </Layer>

        <RemoteCursorsLayer scale={viewport.scale} />
      </Stage>

      {/* Inline Text Editor Overlay */}
      {editingObj && (
        <textarea
          autoFocus
          value={editTextValue}
          onChange={(e) => setEditTextValue(e.target.value)}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setEditingObjectId(null);
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || editingObj.type === 'frame')) {
              e.preventDefault();
              commitTextEdit();
            }
          }}
          style={{
            position: 'absolute',
            left: `${editingObj.x * viewport.scale + viewport.x + (editingObj.type === 'frame' ? 10 : 12) * viewport.scale}px`,
            top: `${
              (editingObj.type === 'frame' ? editingObj.y - 28 : editingObj.y + 12) *
                viewport.scale +
              viewport.y
            }px`,
            width: `${Math.max(120, (editingObj.w - 24) * viewport.scale)}px`,
            height: `${
              editingObj.type === 'frame'
                ? 28 * viewport.scale
                : Math.max(36, (editingObj.h - 24) * viewport.scale)
            }px`,
            fontSize: `${(editingObj.style.fontSize ?? 16) * viewport.scale}px`,
            fontWeight: editingObj.style.fontWeight === 'bold' ? 700 : 400,
            textAlign: editingObj.style.textAlign || 'left',
            color:
              editingObj.style.textColor ||
              (editingObj.type === 'text' && theme === 'dark' ? '#F8FAFC' : '#1E293B'),
          }}
          className="z-40 resize-none rounded-md bg-transparent outline-none ring-2 ring-indigo-500 p-1 font-sans leading-snug"
        />
      )}
    </div>
  );
}

function isInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}
