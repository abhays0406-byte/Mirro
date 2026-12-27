import {
  Circle,
  Frame,
  Hand,
  MousePointer2,
  MoveUpRight,
  Square,
  StickyNote,
  Type,
} from 'lucide-react';
import { useBoardStore } from '../../store/useBoardStore';
import type { ToolType } from '../../types/board';

const TOOLS: Array<{
  id: ToolType;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
  requiresEdit?: boolean;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { id: 'hand', label: 'Hand / Pan', shortcut: 'H', icon: Hand },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'N', icon: StickyNote, requiresEdit: true },
  { id: 'text', label: 'Text', shortcut: 'T', icon: Type, requiresEdit: true },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: Square, requiresEdit: true },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: Circle, requiresEdit: true },
  { id: 'connector', label: 'Connector', shortcut: 'C', icon: MoveUpRight, requiresEdit: true },
  { id: 'frame', label: 'Frame', shortcut: 'F', icon: Frame, requiresEdit: true },
];

export function LeftToolbar() {
  const activeTool = useBoardStore((s) => s.activeTool);
  const canEdit = useBoardStore((s) => s.canEdit);
  const theme = useBoardStore((s) => s.theme);
  const setTool = useBoardStore((s) => s.setTool);

  const isDark = theme === 'dark';

  return (
    <aside
      className={`absolute left-3 top-1/2 z-20 -translate-y-1/2 flex flex-col gap-1 rounded-2xl border p-1.5 shadow-xl backdrop-blur-md transition-colors ${
        isDark
          ? 'border-slate-800 bg-slate-900/95 text-slate-200'
          : 'border-slate-200/90 bg-white/95 text-slate-700'
      }`}
    >
      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        const disabled = Boolean(tool.requiresEdit && !canEdit);
        const isActive = activeTool === tool.id;

        return (
          <button
            key={tool.id}
            type="button"
            disabled={disabled}
            onClick={() => setTool(tool.id)}
            title={`${tool.label} (${tool.shortcut})${disabled ? ' — Read-only' : ''}`}
            className={`group relative flex h-10 w-10 items-center justify-center rounded-xl transition-all ${
              isActive
                ? 'bg-indigo-600 text-white shadow-sm'
                : disabled
                  ? 'opacity-35 cursor-not-allowed'
                  : isDark
                    ? 'hover:bg-slate-800 text-slate-300'
                    : 'hover:bg-slate-100 text-slate-600'
            }`}
          >
            <Icon className="h-[18px] w-[18px]" />
            <span className="pointer-events-none absolute left-12 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              {tool.label} <span className="text-slate-400 ml-1">{tool.shortcut}</span>
            </span>
          </button>
        );
      })}
    </aside>
  );
}
