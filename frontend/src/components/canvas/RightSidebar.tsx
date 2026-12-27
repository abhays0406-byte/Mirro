import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Copy,
  Grid,
  Magnet,
  Sliders,
  Trash2,
} from 'lucide-react';
import { STICKY_COLORS, useBoardStore } from '../../store/useBoardStore';
import type { BoardObjectStyle } from '../../types/board';

const FILL_SWATCHES = [
  ...STICKY_COLORS,
  '#EEF2FF',
  '#FFFFFF',
  '#F1F5F9',
  'transparent',
];

const STROKE_SWATCHES = [
  '#4F46E5',
  '#0F172A',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#94A3B8',
  'transparent',
];

export function RightSidebar() {
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const objects = useBoardStore((s) => s.objects);
  const canEdit = useBoardStore((s) => s.canEdit);
  const theme = useBoardStore((s) => s.theme);
  const showGrid = useBoardStore((s) => s.showGrid);
  const snapToGrid = useBoardStore((s) => s.snapToGrid);
  const orderCount = useBoardStore((s) => s.order.length);

  const updateObjects = useBoardStore((s) => s.updateObjects);
  const deleteSelected = useBoardStore((s) => s.deleteSelected);
  const duplicateSelected = useBoardStore((s) => s.duplicateSelected);
  const bringForward = useBoardStore((s) => s.bringForward);
  const sendBackward = useBoardStore((s) => s.sendBackward);
  const toggleGrid = useBoardStore((s) => s.toggleGrid);
  const toggleSnapToGrid = useBoardStore((s) => s.toggleSnapToGrid);

  const isDark = theme === 'dark';
  const primaryObj = selectedIds.length === 1 ? objects[selectedIds[0]] : null;

  const updateStyle = (patch: Partial<BoardObjectStyle>) => {
    if (!canEdit || selectedIds.length === 0) return;
    updateObjects(
      selectedIds.map((id) => ({ id, changes: { style: patch } })),
      { label: 'Update style' }
    );
  };

  const panelBg = isDark
    ? 'border-slate-800 bg-slate-900/95 text-slate-100'
    : 'border-slate-200/90 bg-white/95 text-slate-900';
  const inputBg = isDark
    ? 'border-slate-700 bg-slate-800 text-slate-100'
    : 'border-slate-200 bg-slate-50 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <aside
      className={`absolute right-3 top-18 z-20 w-68 max-h-[calc(100vh-140px)] overflow-y-auto rounded-2xl border p-4 shadow-xl backdrop-blur-md transition-colors hidden md:block ${panelBg}`}
    >
      {selectedIds.length === 0 ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-500">
            <Sliders className="h-3.5 w-3.5" />
            Canvas Settings
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={toggleGrid}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${inputBg}`}
            >
              <span className="inline-flex items-center gap-2">
                <Grid className="h-3.5 w-3.5" />
                Show Grid
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  showGrid ? 'bg-indigo-600 text-white' : 'bg-slate-300 text-slate-700'
                }`}
              >
                {showGrid ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleSnapToGrid}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${inputBg}`}
            >
              <span className="inline-flex items-center gap-2">
                <Magnet className="h-3.5 w-3.5" />
                Snap to Grid
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  snapToGrid ? 'bg-indigo-600 text-white' : 'bg-slate-300 text-slate-700'
                }`}
              >
                {snapToGrid ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>

          <div className={`border-t pt-3 text-xs ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
            <p className={`font-medium mb-2 ${mutedText}`}>Board Stats</p>
            <div className="flex justify-between">
              <span className={mutedText}>Total Objects</span>
              <span className="font-semibold tabular-nums">{orderCount}</span>
            </div>
          </div>

          {!canEdit && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              You have read-only access on this board.
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-500">
              {primaryObj ? `${primaryObj.type} Properties` : `${selectedIds.length} Selected`}
            </span>
            {canEdit && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={bringForward}
                  title="Bring Forward"
                  className={`rounded-lg p-1.5 ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  <ArrowUpToLine className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={sendBackward}
                  title="Send Backward"
                  className={`rounded-lg p-1.5 ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={duplicateSelected}
                  title="Duplicate (Ctrl+D)"
                  className={`rounded-lg p-1.5 ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={deleteSelected}
                  title="Delete (Del)"
                  className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Position & Dimensions */}
          {primaryObj && primaryObj.type !== 'connector' && (
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'X', key: 'x' as const, val: Math.round(primaryObj.x) },
                { label: 'Y', key: 'y' as const, val: Math.round(primaryObj.y) },
                { label: 'W', key: 'w' as const, val: Math.round(primaryObj.w) },
                { label: 'H', key: 'h' as const, val: Math.round(primaryObj.h) },
              ].map((field) => (
                <label key={field.key} className="block">
                  <span className={`text-[11px] font-medium ${mutedText}`}>{field.label}</span>
                  <input
                    type="number"
                    disabled={!canEdit}
                    value={field.val}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      if (Number.isFinite(num)) {
                        updateObjects([
                          {
                            id: primaryObj.id,
                            changes: {
                              [field.key]:
                                field.key === 'w' || field.key === 'h' ? Math.max(24, num) : num,
                            },
                          },
                        ]);
                      }
                    }}
                    className={`mt-1 w-full rounded-lg border px-2.5 py-1 text-xs tabular-nums focus:border-indigo-500 focus:outline-none ${inputBg}`}
                  />
                </label>
              ))}
            </div>
          )}

          {/* Fill Color */}
          {(!primaryObj || (primaryObj.type !== 'connector' && primaryObj.type !== 'text')) && (
            <div>
              <span className={`block text-[11px] font-medium mb-1.5 ${mutedText}`}>Fill Color</span>
              <div className="flex flex-wrap gap-1.5">
                {FILL_SWATCHES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => updateStyle({ fill: color })}
                    title={color}
                    className={`h-6 w-6 rounded-full border transition-transform hover:scale-110 ${
                      primaryObj?.style.fill === color ? 'ring-2 ring-indigo-500 ring-offset-1' : ''
                    } border-slate-300`}
                    style={{
                      backgroundColor: color === 'transparent' ? 'transparent' : color,
                      backgroundImage:
                        color === 'transparent'
                          ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%, transparent 75%, #cbd5e1 75%, #cbd5e1), linear-gradient(45deg, #cbd5e1 25%, transparent 25%, transparent 75%, #cbd5e1 75%, #cbd5e1)'
                          : undefined,
                      backgroundSize: color === 'transparent' ? '8px 8px' : undefined,
                      backgroundPosition: color === 'transparent' ? '0 0, 4px 4px' : undefined,
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Border Color & Width */}
          {(!primaryObj || primaryObj.type !== 'text') && (
            <div className="space-y-2">
              <span className={`block text-[11px] font-medium ${mutedText}`}>Border / Stroke</span>
              <div className="flex flex-wrap gap-1.5">
                {STROKE_SWATCHES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => updateStyle({ stroke: color })}
                    className={`h-5 w-5 rounded-full border border-slate-300 transition-transform hover:scale-110 ${
                      primaryObj?.style.stroke === color
                        ? 'ring-2 ring-indigo-500 ring-offset-1'
                        : ''
                    }`}
                    style={{ backgroundColor: color === 'transparent' ? '#fff' : color }}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className={`text-[11px] ${mutedText}`}>Stroke Width</span>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={0.5}
                  disabled={!canEdit}
                  value={primaryObj?.style.strokeWidth ?? 2}
                  onChange={(e) => updateStyle({ strokeWidth: Number(e.target.value) })}
                  className="w-28 accent-indigo-600"
                />
              </div>
            </div>
          )}

          {/* Text Formatting */}
          {(!primaryObj || primaryObj.type !== 'connector') && (
            <div className="space-y-2">
              <span className={`block text-[11px] font-medium ${mutedText}`}>Typography</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={10}
                  max={72}
                  disabled={!canEdit}
                  value={primaryObj?.style.fontSize ?? 16}
                  onChange={(e) => updateStyle({ fontSize: Number(e.target.value) })}
                  className={`w-16 rounded-lg border px-2 py-1 text-xs tabular-nums ${inputBg}`}
                />
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() =>
                    updateStyle({
                      fontWeight: primaryObj?.style.fontWeight === 'bold' ? 'normal' : 'bold',
                    })
                  }
                  className={`rounded-lg border p-1.5 ${
                    primaryObj?.style.fontWeight === 'bold'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-600'
                      : inputBg
                  }`}
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                {(['left', 'center', 'right'] as const).map((align) => {
                  const Icon =
                    align === 'left' ? AlignLeft : align === 'center' ? AlignCenter : AlignRight;
                  return (
                    <button
                      key={align}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => updateStyle({ textAlign: align })}
                      className={`rounded-lg border p-1.5 ${
                        primaryObj?.style.textAlign === align
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-600'
                          : inputBg
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Opacity */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className={`text-[11px] font-medium ${mutedText}`}>Opacity</span>
              <span className="text-[11px] tabular-nums">
                {Math.round((primaryObj?.style.opacity ?? 1) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              disabled={!canEdit}
              value={primaryObj?.style.opacity ?? 1}
              onChange={(e) => updateStyle({ opacity: Number(e.target.value) })}
              className="w-full accent-indigo-600"
            />
          </div>
        </div>
      )}
    </aside>
  );
}
