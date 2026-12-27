import { Magnet, Maximize2, Minus, Plus } from 'lucide-react';
import { useBoardStore } from '../../store/useBoardStore';

interface BottomBarProps {
  stageSize: { width: number; height: number };
}

export function BottomBar({ stageSize }: BottomBarProps) {
  const viewport = useBoardStore((s) => s.viewport);
  const snapToGrid = useBoardStore((s) => s.snapToGrid);
  const theme = useBoardStore((s) => s.theme);
  const objects = useBoardStore((s) => s.objects);
  const order = useBoardStore((s) => s.order);

  const zoomBy = useBoardStore((s) => s.zoomBy);
  const fitToScreen = useBoardStore((s) => s.fitToScreen);
  const resetZoom = useBoardStore((s) => s.resetZoom);
  const toggleSnapToGrid = useBoardStore((s) => s.toggleSnapToGrid);

  const isDark = theme === 'dark';

  const barClasses = isDark
    ? 'border-slate-800 bg-slate-900/95 text-slate-200'
    : 'border-slate-200/90 bg-white/95 text-slate-700';

  // Compute minimap bounding box
  const objList = order.map((id) => objects[id]).filter(Boolean);
  let minX = -400;
  let minY = -300;
  let maxX = 800;
  let maxY = 600;
  for (const o of objList) {
    minX = Math.min(minX, o.x - 100);
    minY = Math.min(minY, o.y - 100);
    maxX = Math.max(maxX, o.x + o.w + 100);
    maxY = Math.max(maxY, o.y + o.h + 100);
  }
  const mapW = 140;
  const mapH = 88;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const mapScale = Math.min(mapW / spanX, mapH / spanY);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex items-end justify-between px-4">
      {/* Left: Snap toggle */}
      <div className="pointer-events-auto hidden sm:flex items-center gap-2">
        <button
          type="button"
          onClick={toggleSnapToGrid}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-lg backdrop-blur-md transition-colors ${barClasses} ${
            snapToGrid ? 'ring-2 ring-indigo-500/50 text-indigo-600' : ''
          }`}
          title="Toggle Snap to Grid"
        >
          <Magnet className="h-3.5 w-3.5" />
          Snap {snapToGrid ? 'On' : 'Off'}
        </button>
      </div>

      {/* Center: Zoom Controls */}
      <div
        className={`pointer-events-auto mx-auto sm:mx-0 flex items-center gap-1 rounded-2xl border p-1 shadow-xl backdrop-blur-md ${barClasses}`}
      >
        <button
          type="button"
          onClick={() => zoomBy(0.85, { x: stageSize.width / 2, y: stageSize.height / 2 })}
          title="Zoom Out"
          className={`rounded-xl p-1.5 transition-colors ${
            isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
          }`}
        >
          <Minus className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => resetZoom(stageSize.width, stageSize.height)}
          title="Reset Zoom to 100%"
          className={`min-w-[52px] rounded-xl px-2 py-1 text-xs font-semibold tabular-nums transition-colors ${
            isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
          }`}
        >
          {Math.round(viewport.scale * 100)}%
        </button>

        <button
          type="button"
          onClick={() => zoomBy(1.18, { x: stageSize.width / 2, y: stageSize.height / 2 })}
          title="Zoom In"
          className={`rounded-xl p-1.5 transition-colors ${
            isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
          }`}
        >
          <Plus className="h-4 w-4" />
        </button>

        <div className={`mx-0.5 h-4 w-px ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

        <button
          type="button"
          onClick={() => fitToScreen(stageSize.width, stageSize.height)}
          title="Fit all objects to screen"
          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors ${
            isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
          }`}
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Fit</span>
        </button>
      </div>

      {/* Right: Mini-map */}
      <div
        className={`pointer-events-auto hidden lg:block rounded-2xl border p-2 shadow-xl backdrop-blur-md ${barClasses}`}
      >
        <svg width={mapW} height={mapH} className="overflow-hidden rounded-lg bg-slate-500/10">
          {objList.map((obj) => (
            <rect
              key={obj.id}
              x={(obj.x - minX) * mapScale}
              y={(obj.y - minY) * mapScale}
              width={Math.max(3, Math.abs(obj.w) * mapScale)}
              height={Math.max(3, Math.abs(obj.h) * mapScale)}
              rx={1}
              fill={obj.type === 'frame' ? 'rgba(99,102,241,0.2)' : obj.style.fill || '#6366F1'}
              stroke="#6366F1"
              strokeWidth={0.5}
            />
          ))}
          {/* Current viewport indicator */}
          <rect
            x={(-viewport.x / viewport.scale - minX) * mapScale}
            y={(-viewport.y / viewport.scale - minY) * mapScale}
            width={(stageSize.width / viewport.scale) * mapScale}
            height={(stageSize.height / viewport.scale) * mapScale}
            fill="rgba(79, 70, 229, 0.08)"
            stroke="#4F46E5"
            strokeWidth={1.2}
          />
        </svg>
      </div>
    </div>
  );
}
