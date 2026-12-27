import {
  ArrowLeft,
  Check,
  Cloud,
  CloudOff,
  Download,
  History,
  Loader2,
  MessageSquare,
  Moon,
  Redo2,
  RefreshCw,
  Sparkles,
  Sun,
  Undo2,
  Users,
} from 'lucide-react';
import type Konva from 'konva';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useBoardStore } from '../../store/useBoardStore';
import { usePresenceStore } from '../../store/usePresenceStore';
import { useRealtimeEventsStore } from '../../store/useRealtimeEventsStore';
import { YjsBoardPersistenceAdapter } from '../../store/yjsBoardAdapter';
import type { Board } from '../../types/board';
import { Avatar } from '../Avatar';
import { NotificationCenter } from '../NotificationCenter';
import { RoleBadge } from '../RoleBadge';

interface TopBarProps {
  board: Board;
  stageRef: React.RefObject<Konva.Stage | null>;
  onRenameBoard: (newTitle: string) => Promise<void>;
  onOpenHistory: () => void;
  onToggleComments: () => void;
  onOpenAI: () => void;
}

export function TopBar({
  board,
  stageRef,
  onRenameBoard,
  onOpenHistory,
  onToggleComments,
  onOpenAI,
}: TopBarProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(board.title);
  const [presenceOpen, setPresenceOpen] = useState(false);
  const presenceRef = useRef<HTMLDivElement>(null);

  const canEdit = useBoardStore((s) => s.canEdit);
  const adapter = useBoardStore((s) => s.adapter);
  const undoStackLen = useBoardStore((s) => s.undoStack.length);
  const redoStackLen = useBoardStore((s) => s.redoStack.length);
  const yjsCanUndo = useBoardStore((s) => s.yjsCanUndo);
  const yjsCanRedo = useBoardStore((s) => s.yjsCanRedo);
  const scale = useBoardStore((s) => s.viewport.scale);
  const theme = useBoardStore((s) => s.theme);

  const collaborators = usePresenceStore((s) => s.collaborators);
  const connectionStatus = usePresenceStore((s) => s.connectionStatus);
  const hasUnreadBoardComments = useRealtimeEventsStore((s) => s.hasUnreadBoardComments);
  const commentsCount = useRealtimeEventsStore((s) => s.comments.length);

  const isYjs = adapter instanceof YjsBoardPersistenceAdapter;
  const undoCount = isYjs ? (yjsCanUndo ? 1 : 0) : undoStackLen;
  const redoCount = isYjs ? (yjsCanRedo ? 1 : 0) : redoStackLen;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (presenceRef.current && !presenceRef.current.contains(e.target as Node)) {
        setPresenceOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);
  const setTheme = useBoardStore((s) => s.setTheme);

  useEffect(() => {
    setTitleValue(board.title);
  }, [board.title]);

  const handleTitleCommit = async () => {
    setEditingTitle(false);
    const trimmed = titleValue.trim();
    if (!trimmed || trimmed === board.title) {
      setTitleValue(board.title);
      return;
    }
    await onRenameBoard(trimmed);
  };

  const handleExportPng = () => {
    const stage = stageRef.current;
    if (!stage) return;
    const dataUrl = stage.toDataURL({ pixelRatio: 2 });
    const link = document.createElement('a');
    link.download = `${board.title.replace(/[^a-z0-9-_]+/gi, '_')}.png`;
    link.href = dataUrl;
    link.click();
    showToast('Board exported as PNG', 'success');
  };

  const isDark = theme === 'dark';

  return (
    <header
      className={`z-30 flex h-14 items-center justify-between border-b px-3 sm:px-4 transition-colors ${
        isDark
          ? 'border-slate-800 bg-slate-900/95 text-slate-100'
          : 'border-slate-200/90 bg-white/95 text-slate-900'
      } backdrop-blur-md`}
    >
      {/* Left: Back & Board Title */}
      <div className="flex items-center gap-2.5 min-w-0">
        <Link
          to={`/workspaces/${board.workspaceId}`}
          className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors ${
            isDark
              ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
          title="Back to workspace"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden md:inline">Workspace</span>
        </Link>

        <div className={`h-5 w-px ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

        {editingTitle && canEdit ? (
          <input
            autoFocus
            value={titleValue}
            onChange={(e) => setTitleValue(e.target.value)}
            onBlur={() => void handleTitleCommit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleTitleCommit();
              if (e.key === 'Escape') {
                setTitleValue(board.title);
                setEditingTitle(false);
              }
            }}
            className={`rounded-lg border px-2.5 py-1 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-white'
                : 'border-indigo-300 bg-white text-slate-900'
            }`}
          />
        ) : (
          <button
            type="button"
            onClick={() => canEdit && setEditingTitle(true)}
            disabled={!canEdit}
            title={canEdit ? 'Click to rename board' : board.title}
            className={`truncate max-w-[180px] sm:max-w-xs rounded-lg px-2 py-1 text-sm font-semibold transition-colors ${
              canEdit
                ? isDark
                  ? 'hover:bg-slate-800'
                  : 'hover:bg-slate-100'
                : 'cursor-default'
            }`}
          >
            {board.title}
          </button>
        )}

        {board.myRole && (
          <div className="hidden sm:block">
            <RoleBadge role={board.myRole} />
          </div>
        )}

        {/* Connection & Sync indicator */}
        <div
          className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
            connectionStatus === 'offline'
              ? 'bg-rose-50 text-rose-700'
              : connectionStatus === 'reconnecting'
                ? 'bg-amber-50 text-amber-700'
                : connectionStatus === 'syncing'
                  ? isDark
                    ? 'bg-slate-800 text-indigo-400'
                    : 'bg-indigo-50 text-indigo-700'
                  : isDark
                    ? 'bg-slate-800 text-emerald-400'
                    : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {connectionStatus === 'offline' ? (
            <>
              <CloudOff className="h-3 w-3" />
              Offline
            </>
          ) : connectionStatus === 'reconnecting' ? (
            <>
              <RefreshCw className="h-3 w-3 animate-spin" />
              Reconnecting...
            </>
          ) : connectionStatus === 'syncing' ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              Syncing...
            </>
          ) : (
            <>
              <Cloud className="h-3 w-3" />
              <Check className="h-3 w-3 -ml-1" />
              Synced
            </>
          )}
        </div>
      </div>

      {/* Center: Undo / Redo */}
      {canEdit && (
        <div
          className={`flex items-center gap-1 rounded-xl border p-1 ${
            isDark ? 'border-slate-800 bg-slate-800/60' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <button
            type="button"
            onClick={undo}
            disabled={undoCount === 0}
            title="Undo (Ctrl+Z)"
            className={`rounded-lg p-1.5 transition-colors disabled:opacity-35 ${
              isDark ? 'hover:bg-slate-700' : 'hover:bg-white hover:shadow-xs'
            }`}
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={redoCount === 0}
            title="Redo (Ctrl+Shift+Z)"
            className={`rounded-lg p-1.5 transition-colors disabled:opacity-35 ${
              isDark ? 'hover:bg-slate-700' : 'hover:bg-white hover:shadow-xs'
            }`}
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Right: Collaborator Avatar Stack, Zoom %, Theme, Export, User */}
      <div className="flex items-center gap-2">
        {/* Live Collaborators Stack */}
        <div className="relative" ref={presenceRef}>
          <button
            type="button"
            onClick={() => setPresenceOpen((prev) => !prev)}
            title="Active collaborators"
            className={`flex items-center gap-1.5 rounded-full border px-2 py-1 transition-colors ${
              isDark
                ? 'border-slate-800 bg-slate-800/70 hover:bg-slate-800'
                : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
            }`}
          >
            <div className="flex -space-x-2">
              {collaborators.slice(0, 4).map((c) => (
                <div
                  key={c.clientId}
                  className="relative rounded-full ring-2"
                  style={{ ['--tw-ring-color' as string]: c.color }}
                >
                  <Avatar name={c.name} avatar={c.avatar} size="sm" />
                </div>
              ))}
              {collaborators.length > 4 && (
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-700 text-[11px] font-semibold text-white ring-2 ring-white">
                  +{collaborators.length - 4}
                </div>
              )}
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium px-1">
              <Users className="h-3.5 w-3.5 text-indigo-500" />
              {collaborators.length + (user ? 1 : 0)}
            </span>
          </button>

          {presenceOpen && (
            <div
              className={`absolute right-0 mt-2 w-72 rounded-2xl border p-3 shadow-xl z-40 ${
                isDark
                  ? 'border-slate-800 bg-slate-900 text-slate-100'
                  : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200/60">
                <span className="text-xs font-semibold uppercase tracking-wider text-indigo-500">
                  Active Collaborators ({collaborators.length + (user ? 1 : 0)})
                </span>
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                <NotificationCenter isDark={isDark} />

        {user && (
                  <div className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                      <Avatar name={user.name} avatar={user.avatar} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{user.name} (You)</p>
                        <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                      </div>
                    </div>
                    {board.myRole && <RoleBadge role={board.myRole} />}
                  </div>
                )}
                {collaborators.map((c) => (
                  <div
                    key={c.clientId}
                    className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <Avatar name={c.name} avatar={c.avatar} size="sm" />
                      <p className="text-xs font-semibold truncate">{c.name}</p>
                    </div>
                    <RoleBadge role={c.role} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <span
          className={`hidden sm:inline-block rounded-lg px-2 py-1 text-xs font-medium tabular-nums ${
            isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {Math.round(scale * 100)}%
        </span>

        <button
          type="button"
          onClick={onOpenAI}
          title="AI Facilitator"
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:opacity-95 transition-opacity"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">AI Facilitator</span>
        </button>

        <button
          type="button"
          onClick={onToggleComments}
          title="Comments"
          className={`relative inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors ${
            isDark
              ? 'text-slate-300 hover:bg-slate-800'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          <span className="hidden lg:inline">Comments</span>
          {commentsCount > 0 && (
            <span className="rounded-full bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700">
              {commentsCount}
            </span>
          )}
          {hasUnreadBoardComments && (
            <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-indigo-600" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenHistory}
          title="Version History"
          className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors ${
            isDark
              ? 'text-slate-300 hover:bg-slate-800'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <History className="h-4 w-4" />
          <span className="hidden lg:inline">History</span>
        </button>

        <button
          type="button"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          title={isDark ? 'Switch to light canvas' : 'Switch to dark canvas'}
          className={`rounded-xl p-2 transition-colors ${
            isDark
              ? 'text-slate-300 hover:bg-slate-800'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={handleExportPng}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 transition-colors"
          title="Export board as PNG"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Export</span>
        </button>

        <NotificationCenter isDark={isDark} />

        {user && (
          <div className="pl-1" title={`${user.name} (${user.email})`}>
            <Avatar name={user.name} avatar={user.avatar} size="sm" />
          </div>
        )}
      </div>
    </header>
  );
}
