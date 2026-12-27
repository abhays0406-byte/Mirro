import { Crown, Eye, MessageSquare, Pencil } from 'lucide-react';
import type { Role } from '../types';

const ROLE_STYLES: Record<Role, { label: string; classes: string; icon: typeof Crown }> = {
  OWNER: {
    label: 'Owner',
    classes: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    icon: Crown,
  },
  EDITOR: {
    label: 'Editor',
    classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: Pencil,
  },
  COMMENTER: {
    label: 'Commenter',
    classes: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: MessageSquare,
  },
  VIEWER: {
    label: 'Viewer',
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Eye,
  },
};

export function RoleBadge({ role }: { role: Role }) {
  const cfg = ROLE_STYLES[role];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.classes}`}
    >
      <Icon className="h-3 w-3" />
      {cfg.label}
    </span>
  );
}
