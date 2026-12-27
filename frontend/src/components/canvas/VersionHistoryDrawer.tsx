import {
  AlertTriangle,
  BookmarkPlus,
  Clock,
  Eye,
  History,
  Loader2,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api, ApiError } from '../../lib/api';
import { useBoardStore } from '../../store/useBoardStore';
import type { BoardObject, BoardVersion, VersionKind } from '../../types/board';
import { Avatar } from '../Avatar';

interface VersionHistoryDrawerProps {
  boardId: string;
  isOpen: boolean;
  onClose: () => void;
}

const KIND_BADGE: Record<VersionKind, { label: string; classes: string }> = {
  MANUAL: { label: 'Manual', classes: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  AUTO: { label: 'Auto', classes: 'bg-slate-100 text-slate-600 border-slate-200' },
  RESTORE: { label: 'Restore', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
};

export function VersionHistoryDrawer({
  boardId,
  isOpen,
  onClose,
}: VersionHistoryDrawerProps) {
  const { showToast } = useToast();
  const canEdit = useBoardStore((s) => s.canEdit);
  const theme = useBoardStore((s) => s.theme);
  const isDark = theme === 'dark';

  const [versions, setVersions] = useState<BoardVersion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'ALL' | VersionKind>('ALL');

  // Create version form
  const [newLabel, setNewLabel] = useState('');
  const [creating, setCreating] = useState(false);

  // Preview state
  const [previewData, setPreviewData] = useState<{
    version: BoardVersion;
    objects: BoardObject[];
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Restore confirmation state
  const [confirmRestore, setConfirmRestore] = useState<BoardVersion | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadVersions = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.versions.list(boardId, 1, 50);
      setVersions(res.versions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load version history');
    } finally {
      setIsLoading(false);
    }
  }, [boardId]);

  useEffect(() => {
    if (isOpen) {
      void loadVersions();
    }
  }, [isOpen, loadVersions]);

  const handleCreateVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setCreating(true);
    try {
      const { version } = await api.versions.create(boardId, { label: newLabel.trim() });
      setVersions((prev) => [version, ...prev]);
      setNewLabel('');
      showToast(`Saved version "${version.label}"`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to save version', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handlePreview = async (versionId: string) => {
    setLoadingPreview(true);
    try {
      const res = await api.versions.preview(boardId, versionId);
      setPreviewData(res);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to load preview', 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleRestore = async () => {
    if (!confirmRestore) return;
    setRestoring(true);
    try {
      await api.versions.restore(boardId, confirmRestore.id);
      showToast(`Restored board to "${confirmRestore.label}"`, 'success');
      setConfirmRestore(null);
      setPreviewData(null);
      await loadVersions();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to restore version', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const filtered = useMemo(() => {
    return versions.filter((v) => {
      const matchesSearch =
        v.label.toLowerCase().includes(search.toLowerCase()) ||
        v.createdBy.name.toLowerCase().includes(search.toLowerCase());
      const matchesKind = kindFilter === 'ALL' || v.kind === kindFilter;
      return matchesSearch && matchesKind;
    });
  }, [versions, search, kindFilter]);

  if (!isOpen) return null;

  const panelBg = isDark
    ? 'border-slate-800 bg-slate-900 text-slate-100'
    : 'border-slate-200 bg-white text-slate-900';

  return (
    <>
      <div className="fixed inset-y-0 right-0 z-40 w-full max-w-md border-l shadow-2xl flex flex-col transition-transform duration-200 ${panelBg}">
        <div className={`flex h-full flex-col border-l ${panelBg}`}>
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <History className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Version History</h2>
                <p className="text-[11px] text-slate-500">
                  Browse, preview, and restore board checkpoints
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close version history"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Save Named Version */}
          {canEdit && (
            <form
              onSubmit={handleCreateVersion}
              className="border-b border-slate-200/70 px-5 py-3.5 flex gap-2"
            >
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Name this checkpoint (e.g. v1.0 Review)"
                className={`flex-1 rounded-xl border px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-900'
                }`}
                required
              />
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 shrink-0"
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="h-3.5 w-3.5" />
                )}
                Save
              </button>
            </form>
          )}

          {/* Search & Filter */}
          <div className="border-b border-slate-200/70 px-5 py-3 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search versions or authors..."
                className={`w-full rounded-xl border py-1.5 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-900'
                }`}
              />
            </div>

            <div className="flex gap-1.5">
              {(['ALL', 'MANUAL', 'AUTO', 'RESTORE'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    kindFilter === k
                      ? 'bg-indigo-600 text-white'
                      : isDark
                        ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {k === 'ALL' ? 'All' : KIND_BADGE[k].label}
                </button>
              ))}
            </div>
          </div>

          {/* Timeline List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl border border-slate-200/50 bg-slate-100/50 animate-pulse"
                  />
                ))}
              </div>
            ) : error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-700">
                {error}
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center">
                <Clock className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 text-sm font-medium">No versions found</p>
                <p className="mt-1 text-xs text-slate-500">
                  Save a manual checkpoint above to track milestones.
                </p>
              </div>
            ) : (
              filtered.map((v, idx) => {
                const badge = KIND_BADGE[v.kind] || KIND_BADGE.MANUAL;
                return (
                  <div
                    key={v.id}
                    className={`rounded-2xl border p-4 transition-all ${
                      isDark
                        ? 'border-slate-800 bg-slate-800/40 hover:border-slate-700'
                        : 'border-slate-200 bg-white hover:border-indigo-200 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold truncate">{v.label}</span>
                          {idx === 0 && kindFilter === 'ALL' && !search && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                              Latest
                            </span>
                          )}
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.classes}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                          <Avatar name={v.createdBy.name} avatar={v.createdBy.avatar} size="sm" />
                          <span className="truncate">{v.createdBy.name}</span>
                          <span>·</span>
                          <span>{new Date(v.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {v.objectCount} {v.objectCount === 1 ? 'object' : 'objects'}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-200/50 pt-2.5">
                      <button
                        type="button"
                        disabled={loadingPreview}
                        onClick={() => void handlePreview(v.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          isDark
                            ? 'border-slate-700 hover:bg-slate-800'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview
                      </button>

                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setConfirmRestore(v)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Read-Only Preview Modal */}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden ${panelBg}`}>
            <div className="flex items-center justify-between border-b border-slate-200/70 px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Read-Only Preview
                  </span>
                  <h3 className="text-base font-semibold">{previewData.version.label}</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {previewData.objects.length} objects · Saved{' '}
                  {new Date(previewData.version.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewData(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6">
              <div className="h-72 w-full rounded-xl border border-slate-200 bg-canvas-dots overflow-hidden flex items-center justify-center">
                {previewData.objects.length === 0 ? (
                  <p className="text-sm text-slate-400">Empty board in this version</p>
                ) : (
                  <svg viewBox="0 0 800 450" className="h-full w-full">
                    {previewData.objects.map((obj) => (
                      <g key={obj.id}>
                        <rect
                          x={Math.max(10, Math.min(700, obj.x * 0.6 + 60))}
                          y={Math.max(10, Math.min(380, obj.y * 0.6 + 40))}
                          width={Math.max(20, Math.min(200, Math.abs(obj.w) * 0.6))}
                          height={Math.max(14, Math.min(150, Math.abs(obj.h) * 0.6))}
                          rx={obj.type === 'ellipse' ? 40 : 6}
                          fill={obj.style?.fill || '#FEF08A'}
                          stroke={obj.style?.stroke || '#64748B'}
                          strokeWidth={1.5}
                        />
                      </g>
                    ))}
                  </svg>
                )}
              </div>

              <div className="mt-5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewData(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium hover:bg-slate-50"
                >
                  Close
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(previewData.version)}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Restore This Version
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {confirmRestore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${panelBg}`}>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold">Restore Version?</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Restoring <strong>&ldquo;{confirmRestore.label}&rdquo;</strong> will replace the
                  current live board for all connected collaborators. A safety backup of the current
                  board will be created automatically.
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setConfirmRestore(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void handleRestore()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {restoring && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirm Restore
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
