import type Konva from 'konva';
import React, { useCallback } from 'react';
import { Arrow, Circle, Ellipse, Group, Line, Rect, Text } from 'react-konva';
import { useBoardStore } from '../../store/useBoardStore';
import type { BoardObject } from '../../types/board';

interface CanvasObjectItemProps {
  id: string;
  isSelected: boolean;
  isEditing: boolean;
  canEdit: boolean;
  isSelectTool: boolean;
  theme: 'light' | 'dark';
  registerNode: (id: string, node: Konva.Node | null) => void;
  onSelect: (id: string, shiftKey: boolean) => void;
  onStartEdit: (id: string) => void;
}

function findSnapTarget(
  px: number,
  py: number,
  objects: Record<string, BoardObject>,
  excludeId: string
): { objectId: string; x: number; y: number } | null {
  const threshold = 36;
  for (const obj of Object.values(objects)) {
    if (obj.id === excludeId || obj.type === 'connector' || obj.type === 'frame') continue;
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    if (Math.hypot(px - cx, py - cy) <= Math.max(threshold, Math.min(obj.w, obj.h) / 2)) {
      return { objectId: obj.id, x: cx, y: cy };
    }
  }
  return null;
}

export const CanvasObjectItem = React.memo(function CanvasObjectItem({
  id,
  isSelected,
  isEditing,
  canEdit,
  isSelectTool,
  theme,
  registerNode,
  onSelect,
  onStartEdit,
}: CanvasObjectItemProps) {
  const obj = useBoardStore((s) => s.objects[id]);
  const updateObjects = useBoardStore((s) => s.updateObjects);
  const snapToGrid = useBoardStore((s) => s.snapToGrid);
  const gridSize = useBoardStore((s) => s.gridSize);

  const snap = useCallback(
    (v: number) => (snapToGrid ? Math.round(v / gridSize) * gridSize : v),
    [snapToGrid, gridSize]
  );

  if (!obj) return null;

  const { style } = obj;
  const opacity = style.opacity ?? 1;
  const draggable = canEdit && isSelectTool && !isEditing;

  const handleDragEnd = (e: Konva.KonvaEventObject<DragEvent>) => {
    const node = e.target;
    const nx = snap(node.x());
    const ny = snap(node.y());
    node.position({ x: nx, y: ny });

    if (nx !== obj.x || ny !== obj.y) {
      updateObjects([{ id: obj.id, changes: { x: nx, y: ny } }], { label: `Move ${obj.type}` });
    }
  };

  const handleTransformEnd = (e: Konva.KonvaEventObject<Event>) => {
    const node = e.target;
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);

    const nx = snap(node.x());
    const ny = snap(node.y());
    const nw = Math.max(24, Math.round(obj.w * scaleX));
    const nh = Math.max(24, Math.round(obj.h * scaleY));

    node.position({ x: nx, y: ny });
    updateObjects(
      [{ id: obj.id, changes: { x: nx, y: ny, w: nw, h: nh } }],
      { label: `Resize ${obj.type}` }
    );
  };

  if (obj.type === 'connector') {
    const endX = style.endX ?? obj.x + obj.w;
    const endY = style.endY ?? obj.y + obj.h;
    const strokeColor = isSelected ? '#4F46E5' : style.stroke || '#475569';
    const strokeWidth = style.strokeWidth ?? 2.5;
    const points = [obj.x, obj.y, endX, endY];

    const handleEndpointDragEnd = (which: 'start' | 'end', e: Konva.KonvaEventObject<DragEvent>) => {
      e.cancelBubble = true;
      const px = snap(e.target.x());
      const py = snap(e.target.y());
      const allObjs = useBoardStore.getState().objects;
      const snapped = findSnapTarget(px, py, allObjs, obj.id);

      const finalX = snapped ? snapped.x : px;
      const finalY = snapped ? snapped.y : py;

      if (which === 'start') {
        updateObjects(
          [
            {
              id: obj.id,
              changes: {
                x: finalX,
                y: finalY,
                w: endX - finalX,
                h: endY - finalY,
                style: { startObjectId: snapped?.objectId ?? null },
              },
            },
          ],
          { label: 'Move connector start' }
        );
      } else {
        updateObjects(
          [
            {
              id: obj.id,
              changes: {
                w: finalX - obj.x,
                h: finalY - obj.y,
                style: {
                  endObjectId: snapped?.objectId ?? null,
                  endX: finalX,
                  endY: finalY,
                },
              },
            },
          ],
          { label: 'Move connector end' }
        );
      }
    };

    return (
      <Group opacity={opacity}>
        {style.arrowEnd !== false ? (
          <Arrow
            points={points}
            stroke={strokeColor}
            fill={strokeColor}
            strokeWidth={strokeWidth}
            hitStrokeWidth={16}
            pointerLength={10}
            pointerWidth={10}
            onClick={(e) => {
              e.cancelBubble = true;
              onSelect(obj.id, e.evt.shiftKey);
            }}
          />
        ) : (
          <Line
            points={points}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            hitStrokeWidth={16}
            onClick={(e) => {
              e.cancelBubble = true;
              onSelect(obj.id, e.evt.shiftKey);
            }}
          />
        )}

        {isSelected && canEdit && (
          <>
            <Circle
              x={obj.x}
              y={obj.y}
              radius={6}
              fill="#FFFFFF"
              stroke="#4F46E5"
              strokeWidth={2}
              draggable
              onDragEnd={(e) => handleEndpointDragEnd('start', e)}
            />
            <Circle
              x={endX}
              y={endY}
              radius={6}
              fill="#FFFFFF"
              stroke="#4F46E5"
              strokeWidth={2}
              draggable
              onDragEnd={(e) => handleEndpointDragEnd('end', e)}
            />
          </>
        )}
      </Group>
    );
  }

  return (
    <Group
      ref={(node) => registerNode(obj.id, node)}
      x={obj.x}
      y={obj.y}
      width={obj.w}
      height={obj.h}
      opacity={opacity}
      draggable={draggable}
      onClick={(e) => {
        e.cancelBubble = true;
        onSelect(obj.id, e.evt.shiftKey);
      }}
      onTap={(e) => {
        e.cancelBubble = true;
        onSelect(obj.id, false);
      }}
      onDblClick={(e) => {
        e.cancelBubble = true;
        if (canEdit) onStartEdit(obj.id);
      }}
      onDragEnd={handleDragEnd}
      onTransformEnd={handleTransformEnd}
    >
      {obj.type === 'sticky' && (
        <>
          <Rect
            width={obj.w}
            height={obj.h}
            fill={style.fill || '#FEF08A'}
            stroke={isSelected ? '#4F46E5' : style.stroke || '#EAB308'}
            strokeWidth={isSelected ? 2 : style.strokeWidth || 0}
            cornerRadius={style.cornerRadius ?? 8}
            shadowColor="rgba(15, 23, 42, 0.14)"
            shadowBlur={14}
            shadowOffsetY={4}
          />
          {!isEditing && (
            <Text
              x={14}
              y={14}
              width={Math.max(20, obj.w - 28)}
              height={Math.max(20, obj.h - 28)}
              text={obj.text || ''}
              fontSize={style.fontSize ?? 16}
              fontStyle={style.fontWeight === 'bold' ? 'bold' : 'normal'}
              align={style.textAlign || 'left'}
              fill={style.textColor || '#1E293B'}
              fontFamily="Inter, sans-serif"
              wrap="word"
            />
          )}
        </>
      )}

      {obj.type === 'rectangle' && (
        <>
          <Rect
            width={obj.w}
            height={obj.h}
            fill={style.fill || '#EEF2FF'}
            stroke={isSelected ? '#4F46E5' : style.stroke || '#4F46E5'}
            strokeWidth={style.strokeWidth ?? 2}
            cornerRadius={style.cornerRadius ?? 10}
          />
          {!isEditing && obj.text && (
            <Text
              x={12}
              y={12}
              width={Math.max(20, obj.w - 24)}
              height={Math.max(20, obj.h - 24)}
              text={obj.text}
              fontSize={style.fontSize ?? 15}
              fontStyle={style.fontWeight === 'bold' ? 'bold' : 'normal'}
              align={style.textAlign || 'center'}
              verticalAlign="middle"
              fill={style.textColor || '#1E293B'}
              fontFamily="Inter, sans-serif"
              wrap="word"
            />
          )}
        </>
      )}

      {obj.type === 'ellipse' && (
        <>
          <Ellipse
            x={obj.w / 2}
            y={obj.h / 2}
            radiusX={Math.max(10, obj.w / 2)}
            radiusY={Math.max(10, obj.h / 2)}
            fill={style.fill || '#ECFDF5'}
            stroke={isSelected ? '#4F46E5' : style.stroke || '#10B981'}
            strokeWidth={style.strokeWidth ?? 2}
          />
          {!isEditing && obj.text && (
            <Text
              x={16}
              y={16}
              width={Math.max(20, obj.w - 32)}
              height={Math.max(20, obj.h - 32)}
              text={obj.text}
              fontSize={style.fontSize ?? 15}
              fontStyle={style.fontWeight === 'bold' ? 'bold' : 'normal'}
              align={style.textAlign || 'center'}
              verticalAlign="middle"
              fill={style.textColor || '#1E293B'}
              fontFamily="Inter, sans-serif"
              wrap="word"
            />
          )}
        </>
      )}

      {obj.type === 'text' && (
        <>
          <Rect
            width={obj.w}
            height={obj.h}
            fill={style.fill && style.fill !== 'transparent' ? style.fill : 'transparent'}
            stroke={isSelected ? '#4F46E5' : 'transparent'}
            strokeWidth={isSelected ? 1 : 0}
            dash={[4, 4]}
            cornerRadius={4}
          />
          {!isEditing && (
            <Text
              x={4}
              y={4}
              width={Math.max(20, obj.w - 8)}
              height={Math.max(20, obj.h - 8)}
              text={obj.text || 'Text'}
              fontSize={style.fontSize ?? 20}
              fontStyle={style.fontWeight === 'bold' ? 'bold' : 'normal'}
              align={style.textAlign || 'left'}
              fill={style.textColor || (theme === 'dark' ? '#F8FAFC' : '#0F172A')}
              fontFamily="Inter, sans-serif"
              wrap="word"
            />
          )}
        </>
      )}

      {obj.type === 'frame' && (
        <>
          <Rect
            width={obj.w}
            height={obj.h}
            fill={style.fill || (theme === 'dark' ? '#1E293B' : '#FFFFFF')}
            stroke={isSelected ? '#4F46E5' : style.stroke || '#94A3B8'}
            strokeWidth={isSelected ? 2 : style.strokeWidth ?? 1.5}
            cornerRadius={style.cornerRadius ?? 12}
          />
          {!isEditing && (
            <Text
              x={12}
              y={-24}
              text={obj.text || 'Frame'}
              fontSize={style.fontSize ?? 14}
              fontStyle="bold"
              fill={style.textColor || (theme === 'dark' ? '#CBD5E1' : '#334155')}
              fontFamily="Inter, sans-serif"
            />
          )}
        </>
      )}
    </Group>
  );
});
