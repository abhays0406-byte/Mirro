import { Group, Layer, Line, Rect, Text } from 'react-konva';
import { useBoardStore } from '../../store/useBoardStore';
import { usePresenceStore } from '../../store/usePresenceStore';

interface RemoteCursorsLayerProps {
  scale: number;
}

export function RemoteCursorsLayer({ scale }: RemoteCursorsLayerProps) {
  const collaborators = usePresenceStore((s) => s.collaborators);
  const objects = useBoardStore((s) => s.objects);
  const highlightedObjectId = useBoardStore((s) => s.highlightedObjectId);

  const invScale = 1 / Math.max(0.1, scale);
  const highlightedObj = highlightedObjectId ? objects[highlightedObjectId] : null;

  return (
    <Layer listening={false}>
      {highlightedObj && (
        <Rect
          x={highlightedObj.x - 8 * invScale}
          y={highlightedObj.y - 8 * invScale}
          width={Math.max(20, highlightedObj.w) + 16 * invScale}
          height={Math.max(20, highlightedObj.h) + 16 * invScale}
          stroke="#4F46E5"
          strokeWidth={3.5 * invScale}
          fill="rgba(79, 70, 229, 0.08)"
          cornerRadius={10 * invScale}
          listening={false}
        />
      )}
      {/* Remote selection highlights */}
      {collaborators.map((collab) =>
        collab.selection.map((objId) => {
          const obj = objects[objId];
          if (!obj || obj.type === 'connector') return null;
          return (
            <Rect
              key={`sel-${collab.clientId}-${objId}`}
              x={obj.x - 4 * invScale}
              y={obj.y - 4 * invScale}
              width={obj.w + 8 * invScale}
              height={obj.h + 8 * invScale}
              stroke={collab.color}
              strokeWidth={2 * invScale}
              dash={[6 * invScale, 4 * invScale]}
              cornerRadius={6 * invScale}
              listening={false}
            />
          );
        })
      )}

      {/* Remote live cursors */}
      {collaborators.map((collab) => {
        if (!collab.cursor) return null;
        const labelWidth = Math.max(52, collab.name.length * 7.2 + 16);

        return (
          <Group
            key={`cursor-${collab.clientId}`}
            x={collab.cursor.x}
            y={collab.cursor.y}
            scaleX={invScale}
            scaleY={invScale}
            listening={false}
          >
            {/* Pointer arrow */}
            <Line
              points={[0, 0, 0, 18, 5, 14, 10, 22, 13, 20, 8, 12, 14, 12]}
              closed
              fill={collab.color}
              stroke="#FFFFFF"
              strokeWidth={1.5}
              shadowColor="rgba(15, 23, 42, 0.25)"
              shadowBlur={4}
              shadowOffsetY={1}
            />
            {/* Collaborator name pill */}
            <Group x={14} y={16}>
              <Rect
                width={labelWidth}
                height={22}
                fill={collab.color}
                cornerRadius={999}
                shadowColor="rgba(15, 23, 42, 0.2)"
                shadowBlur={6}
                shadowOffsetY={2}
              />
              <Text
                x={8}
                y={5}
                text={collab.name}
                fontSize={11}
                fontStyle="bold"
                fill="#FFFFFF"
                fontFamily="Inter, sans-serif"
              />
            </Group>
          </Group>
        );
      })}
    </Layer>
  );
}
