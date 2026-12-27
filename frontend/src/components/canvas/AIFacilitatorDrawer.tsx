import {
  AlertCircle,
  Check,
  FileText,
  GitBranch,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  StickyNote,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api, ApiError } from '../../lib/api';
import { useBoardStore } from '../../store/useBoardStore';
import { useRealtimeEventsStore } from '../../store/useRealtimeEventsStore';
import type { Role } from '../../types';
import type {
  AIJob,
  ClusterResult,
  ClusterTheme,
  DiagramResult,
  SummaryActionItem,
  SummaryResult,
} from '../../types/ai';
import type { BoardObject } from '../../types/board';

interface AIFacilitatorDrawerProps {
  boardId: string;
  myRole: Role;
  isOpen: boolean;
  onClose: () => void;
}

type AITab = 'cluster' | 'diagram' | 'summary';

export function AIFacilitatorDrawer({
  boardId,
  myRole,
  isOpen,
  onClose,
}: AIFacilitatorDrawerProps) {
  const { showToast } = useToast();
  const theme = useBoardStore((s) => s.theme);
  const objects = useBoardStore((s) => s.objects);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const viewport = useBoardStore((s) => s.viewport);
  const applyAIOperation = useBoardStore((s) => s.applyAIOperation);
  const createObject = useBoardStore((s) => s.createObject);

  const aiJobs = useRealtimeEventsStore((s) => s.aiJobs);
  const loadAIJobs = useRealtimeEventsStore((s) => s.loadAIJobs);
  const upsertAIJob = useRealtimeEventsStore((s) => s.upsertAIJob);

  const [activeTab, setActiveTab] = useState<AITab>('cluster');
  const [diagramPrompt, setDiagramPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Editable clustering preview state
  const [editableThemes, setEditableThemes] = useState<ClusterTheme[] | null>(null);
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());

  const isDark = theme === 'dark';
  const canModifyBoard = myRole === 'OWNER' || myRole === 'EDITOR';
  const canSummarize = myRole !== 'VIEWER';

  const selectedStickies = useMemo(
    () =>
      selectedIds
        .map((id) => objects[id])
        .filter((o): o is BoardObject => Boolean(o && o.type === 'sticky')),
    [selectedIds, objects]
  );

  useEffect(() => {
    if (isOpen) {
      void loadAIJobs(boardId);
    }
  }, [isOpen, boardId, loadAIJobs]);

  const latestClusterJob = useMemo(
    () => aiJobs.find((j) => j.type === 'CLUSTER'),
    [aiJobs]
  );
  const latestDiagramJob = useMemo(
    () => aiJobs.find((j) => j.type === 'DIAGRAM'),
    [aiJobs]
  );
  const latestSummaryJob = useMemo(
    () => aiJobs.find((j) => j.type === 'SUMMARY'),
    [aiJobs]
  );

  useEffect(() => {
    if (
      latestClusterJob?.status === 'COMPLETED' &&
      latestClusterJob.result &&
      !appliedJobIds.has(latestClusterJob.id)
    ) {
      const res = latestClusterJob.result as ClusterResult;
      setEditableThemes(res.themes.map((t) => ({ ...t, noteIds: [...t.noteIds] })));
    }
  }, [latestClusterJob?.id, latestClusterJob?.status, latestClusterJob?.result, appliedJobIds]);

  const handleStartCluster = async () => {
    if (selectedStickies.length < 2) {
      showToast('Select at least 2 sticky notes on the canvas first', 'info');
      return;
    }
    setSubmitting(true);
    try {
      const { job } = await api.ai.cluster(
        boardId,
        selectedStickies.map((s) => s.id)
      );
      upsertAIJob(job);
      setEditableThemes(null);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to start clustering', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartDiagram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (diagramPrompt.trim().length < 5) return;
    setSubmitting(true);
    try {
      const { job } = await api.ai.diagram(boardId, diagramPrompt.trim());
      upsertAIJob(job);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to start diagram job', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartSummary = async () => {
    setSubmitting(true);
    try {
      const { job } = await api.ai.summarize(boardId);
      upsertAIJob(job);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to start summary', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      const { job } = await api.ai.cancelJob(jobId);
      upsertAIJob(job);
      showToast('AI job cancelled', 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to cancel job', 'error');
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      const { job } = await api.ai.retryJob(jobId);
      upsertAIJob(job);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to retry job', 'error');
    }
  };

  const handleMoveNoteToTheme = (noteId: string, targetThemeIndex: number) => {
    if (!editableThemes) return;
    setEditableThemes((prev) => {
      if (!prev) return prev;
      return prev.map((t, idx) => {
        const filtered = t.noteIds.filter((id) => id !== noteId);
        if (idx === targetThemeIndex) {
          return { ...t, noteIds: [...filtered, noteId] };
        }
        return { ...t, noteIds: filtered };
      });
    });
  };

  const handleApplyClustering = () => {
    if (!editableThemes || !latestClusterJob) return;
    const validThemes = editableThemes.filter((t) => t.noteIds.length > 0);
    if (validThemes.length === 0) return;

    // Place clusters neatly starting at a non-overlapping X offset
    let maxRight = 100;
    for (const obj of Object.values(objects)) {
      if (obj.type !== 'connector') {
        maxRight = Math.max(maxRight, obj.x + obj.w + 80);
      }
    }
    const baseX = Object.keys(objects).length > 0 ? maxRight : 80;
    const baseY = 100;

    const creates: Array<Omit<BoardObject, 'boardId' | 'createdAt' | 'updatedAt'>> = [];
    const updates: Array<{ id: string; changes: Partial<BoardObject> }> = [];

    let currentX = baseX;
    validThemes.forEach((group, gIdx) => {
      const cols = Math.min(2, group.noteIds.length);
      const rows = Math.ceil(group.noteIds.length / cols);
      const noteW = 220;
      const noteH = 180;
      const gap = 24;
      const pad = 28;
      const frameW = cols * noteW + (cols - 1) * gap + pad * 2;
      const frameH = rows * noteH + (rows - 1) * gap + pad * 2;

      creates.push({
        id: crypto.randomUUID(),
        type: 'frame',
        x: currentX,
        y: baseY,
        w: frameW,
        h: frameH,
        text: group.name,
        zIndex: -10 - gIdx,
        style: {
          fill: '#FFFFFF',
          stroke: '#6366F1',
          strokeWidth: 2,
          fontSize: 15,
          fontWeight: 'bold',
          textColor: '#1E293B',
          opacity: 0.95,
          cornerRadius: 12,
        },
      });

      group.noteIds.forEach((noteId, nIdx) => {
        const col = nIdx % cols;
        const row = Math.floor(nIdx / cols);
        updates.push({
          id: noteId,
          changes: {
            x: currentX + pad + col * (noteW + gap),
            y: baseY + pad + row * (noteH + gap),
            zIndex: 10 + nIdx,
          },
        });
      });

      currentX += frameW + 48;
    });

    applyAIOperation(creates, updates);
    setAppliedJobIds((prev) => new Set(prev).add(latestClusterJob.id));
    setEditableThemes(null);
    showToast(`Applied ${validThemes.length} clusters to board (Ctrl+Z to undo)`, 'success');
  };

  const handleApplyDiagram = () => {
    if (!latestDiagramJob || latestDiagramJob.status !== 'COMPLETED' || !latestDiagramJob.result) {
      return;
    }
    const res = latestDiagramJob.result as DiagramResult;
    if (!res.objects || res.objects.length === 0) return;

    // Place diagram at current viewport center or right of existing objects
    let offsetX = (-viewport.x + 200) / viewport.scale;
    let offsetY = (-viewport.y + 140) / viewport.scale;
    if (Object.keys(objects).length > 0) {
      let maxRight = 0;
      for (const obj of Object.values(objects)) {
        if (obj.type !== 'connector') maxRight = Math.max(maxRight, obj.x + obj.w);
      }
      offsetX = maxRight + 100;
      offsetY = 100;
    }

    const idMap = new Map<string, string>();
    for (const spec of res.objects) {
      idMap.set(spec.id, crypto.randomUUID());
    }

    const creates: Array<Omit<BoardObject, 'boardId' | 'createdAt' | 'updatedAt'>> = res.objects.map(
      (spec, idx) => {
        const newId = idMap.get(spec.id)!;
        const style = { ...(spec.style || {}) };
        if (spec.type === 'connector') {
          if (style.startObjectId && idMap.has(style.startObjectId)) {
            style.startObjectId = idMap.get(style.startObjectId);
          }
          if (style.endObjectId && idMap.has(style.endObjectId)) {
            style.endObjectId = idMap.get(style.endObjectId);
          }
          if (style.endX !== undefined) style.endX += offsetX;
          if (style.endY !== undefined) style.endY += offsetY;
        }
        return {
          id: newId,
          type: spec.type,
          x: spec.x + offsetX,
          y: spec.y + offsetY,
          w: spec.w,
          h: spec.h,
          text: spec.text || '',
          zIndex: spec.type === 'frame' ? -5 : 20 + idx,
          style,
        };
      }
    );

    applyAIOperation(creates, []);
    setAppliedJobIds((prev) => new Set(prev).add(latestDiagramJob.id));
    showToast(`Added "${res.title}" (${creates.length} objects) to board`, 'success');
  };

  const handleConvertActionToSticky = (item: SummaryActionItem) => {
    if (!canModifyBoard) {
      showToast('Only Editors and Owners can add sticky notes', 'error');
      return;
    }
    const worldX = (-viewport.x + window.innerWidth / 2) / viewport.scale - 110;
    const worldY = (-viewport.y + window.innerHeight / 2) / viewport.scale - 90;
    const text = `[${item.priority}] ${item.title}${item.description ? `\n\n${item.description}` : ''}`;
    createObject('sticky', worldX, worldY, { text });
    showToast('Action item added as sticky note', 'success');
  };

  if (!isOpen) return null;

  const panelBg = isDark
    ? 'border-slate-800 bg-slate-900 text-slate-100'
    : 'border-slate-200 bg-white text-slate-900';

  const renderJobProgress = (job: AIJob | undefined) => {
    if (!job) return null;
    if (job.status === 'QUEUED' || job.status === 'PROCESSING' || job.status === 'PENDING') {
      return (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-indigo-900">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              {job.status === 'QUEUED' ? 'Queued...' : 'AI analyzing...'}
            </span>
            <span>{job.progress}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-indigo-200 overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${job.progress}%` }}
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleCancelJob(job.id)}
              className="text-[11px] font-medium text-rose-600 hover:underline"
            >
              Cancel
            </button>
          </div>
        </div>
      );
    }

    if (job.status === 'FAILED') {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2 text-xs text-rose-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <p className="flex-1">{job.error || 'AI job failed'}</p>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleRetryJob(job.id)}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
            >
              <RotateCcw className="h-3 w-3" />
              Retry
            </button>
          </div>
        </div>
      );
    }

    if (job.status === 'CANCELLED') {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <XCircle className="h-3.5 w-3.5 text-slate-400" />
            Job cancelled
          </span>
          <button
            type="button"
            onClick={() => void handleRetryJob(job.id)}
            className="font-medium text-indigo-600 hover:underline"
          >
            Retry
          </button>
        </div>
      );
    }

    return null;
  };

  return (
    <aside
      className={`fixed inset-y-0 right-0 z-40 w-full max-w-md border-l shadow-2xl flex flex-col ${panelBg}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold">AI Facilitator</h2>
            <p className="text-[11px] text-slate-500">
              Cluster notes, generate diagrams, and summarize boards
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="Close AI Facilitator"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Capability Tabs */}
      <div className="grid grid-cols-3 gap-1 border-b border-slate-200/70 p-2">
        {[
          { id: 'cluster' as const, label: 'Cluster', icon: Layers },
          { id: 'diagram' as const, label: 'Diagram', icon: GitBranch },
          { id: 'summary' as const, label: 'Summary', icon: FileText },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {activeTab === 'cluster' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Sticky Note Clustering</span>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {selectedStickies.length} selected
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Select 2 or more sticky notes on the canvas, then let AI group them into labelled
                themes. You can rename themes and move notes before applying.
              </p>
              <button
                type="button"
                disabled={!canModifyBoard || selectedStickies.length < 2 || submitting}
                onClick={() => void handleStartCluster()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Cluster Selected Notes
              </button>
            </div>

            {renderJobProgress(latestClusterJob)}

            {editableThemes && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-500">
                    Proposed Clusters ({editableThemes.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditableThemes(null)}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    Reject
                  </button>
                </div>

                {editableThemes.map((group, gIdx) => (
                  <div
                    key={gIdx}
                    className={`rounded-2xl border p-3.5 space-y-2.5 ${
                      isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <input
                      type="text"
                      value={group.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditableThemes((prev) =>
                          prev ? prev.map((t, i) => (i === gIdx ? { ...t, name: val } : t)) : prev
                        );
                      }}
                      className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus:border-indigo-500 focus:outline-none ${
                        isDark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white'
                      }`}
                    />
                    {group.reasoning && (
                      <p className="text-[11px] text-slate-500">{group.reasoning}</p>
                    )}
                    <div className="space-y-1.5">
                      {group.noteIds.map((nid) => {
                        const note = objects[nid];
                        return (
                          <div
                            key={nid}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                              isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
                            }`}
                          >
                            <span className="truncate flex-1">{note?.text || nid}</span>
                            <select
                              value={gIdx}
                              onChange={(e) => handleMoveNoteToTheme(nid, Number(e.target.value))}
                              className="rounded border border-slate-200 bg-transparent px-1.5 py-0.5 text-[10px]"
                            >
                              {editableThemes.map((t, idx) => (
                                <option key={idx} value={idx}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleApplyClustering}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                >
                  <Check className="h-4 w-4" />
                  Apply Clustering to Board
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'diagram' && (
          <div className="space-y-4">
            <form
              onSubmit={handleStartDiagram}
              className="rounded-2xl border border-slate-200/70 p-4 space-y-3"
            >
              <span className="block text-xs font-semibold">Text-to-Diagram Generator</span>
              <textarea
                rows={3}
                value={diagramPrompt}
                onChange={(e) => setDiagramPrompt(e.target.value)}
                placeholder="e.g. Create a user authentication flow with registration, login, OTP verification, password reset, and dashboard."
                className={`w-full resize-none rounded-xl border px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-900'
                }`}
                required
              />
              <button
                type="submit"
                disabled={!canModifyBoard || diagramPrompt.trim().length < 5 || submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitBranch className="h-3.5 w-3.5" />
                )}
                Generate Diagram
              </button>
            </form>

            {renderJobProgress(latestDiagramJob)}

            {latestDiagramJob?.status === 'COMPLETED' && latestDiagramJob.result && (
              <div className="rounded-2xl border border-slate-200/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold">
                    {(latestDiagramJob.result as DiagramResult).title}
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {(latestDiagramJob.result as DiagramResult).objects.length} objects
                  </span>
                </div>

                <div className="h-44 w-full rounded-xl border border-slate-200 bg-canvas-dots overflow-hidden flex items-center justify-center">
                  <svg viewBox="0 0 800 450" className="h-full w-full">
                    {(latestDiagramJob.result as DiagramResult).objects.map((o) =>
                      o.type === 'connector' ? (
                        <line
                          key={o.id}
                          x1={o.x * 0.5 + 40}
                          y1={o.y * 0.5 + 40}
                          x2={(o.style?.endX ?? o.x + o.w) * 0.5 + 40}
                          y2={(o.style?.endY ?? o.y + o.h) * 0.5 + 40}
                          stroke={o.style?.stroke || '#4F46E5'}
                          strokeWidth={2}
                        />
                      ) : (
                        <rect
                          key={o.id}
                          x={Math.max(10, o.x * 0.5 + 40)}
                          y={Math.max(10, o.y * 0.5 + 40)}
                          width={Math.max(24, o.w * 0.5)}
                          height={Math.max(16, o.h * 0.5)}
                          rx={o.type === 'ellipse' ? 30 : 6}
                          fill={o.style?.fill || '#EEF2FF'}
                          stroke={o.style?.stroke || '#4F46E5'}
                          strokeWidth={1.5}
                        />
                      )
                    )}
                  </svg>
                </div>

                <button
                  type="button"
                  disabled={!canModifyBoard}
                  onClick={handleApplyDiagram}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  Add Diagram to Board
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'summary' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/70 p-4 space-y-3">
              <span className="block text-xs font-semibold">Board Summary & Action Items</span>
              <p className="text-xs text-slate-500">
                Analyze all board content to extract themes, blockers, open questions, and
                actionable next steps.
              </p>
              <button
                type="button"
                disabled={!canSummarize || submitting}
                onClick={() => void handleStartSummary()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {latestSummaryJob?.status === 'COMPLETED' ? 'Regenerate Summary' : 'Summarize Board'}
              </button>
            </div>

            {renderJobProgress(latestSummaryJob)}

            {latestSummaryJob?.status === 'COMPLETED' && latestSummaryJob.result && (
              <div className="space-y-4 text-xs">
                {(() => {
                  const sum = latestSummaryJob.result as SummaryResult;
                  return (
                    <>
                      <div className="rounded-2xl border border-slate-200/70 p-4 space-y-2">
                        <h4 className="font-semibold text-indigo-600">Overview</h4>
                        <p className="leading-relaxed text-slate-600">{sum.overview}</p>
                      </div>

                      {sum.themes.length > 0 && (
                        <div className="rounded-2xl border border-slate-200/70 p-4 space-y-2">
                          <h4 className="font-semibold">Key Themes</h4>
                          <ul className="list-disc pl-4 space-y-1 text-slate-600">
                            {sum.themes.map((t, i) => (
                              <li key={i}>{t}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {sum.blockers.length > 0 && (
                        <div className="rounded-2xl border border-rose-200/70 bg-rose-50/40 p-4 space-y-2">
                          <h4 className="font-semibold text-rose-700">Potential Blockers</h4>
                          <ul className="list-disc pl-4 space-y-1 text-rose-700">
                            {sum.blockers.map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {sum.actionItems.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="font-semibold">Action Items ({sum.actionItems.length})</h4>
                          {sum.actionItems.map((item, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-slate-200/80 p-3 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold">{item.title}</span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    item.priority === 'HIGH'
                                      ? 'bg-rose-50 text-rose-700'
                                      : item.priority === 'LOW'
                                        ? 'bg-slate-100 text-slate-600'
                                        : 'bg-amber-50 text-amber-700'
                                  }`}
                                >
                                  {item.priority}
                                </span>
                              </div>
                              {item.description && (
                                <p className="text-slate-500">{item.description}</p>
                              )}
                              {(item.suggestedOwner || item.suggestedDeadline) && (
                                <p className="text-[11px] text-slate-400">
                                  {item.suggestedOwner ? `Suggested: ${item.suggestedOwner}` : ''}
                                  {item.suggestedOwner && item.suggestedDeadline ? ' · ' : ''}
                                  {item.suggestedDeadline ? `Target: ${item.suggestedDeadline}` : ''}
                                </p>
                              )}
                              {canModifyBoard && (
                                <button
                                  type="button"
                                  onClick={() => handleConvertActionToSticky(item)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium hover:bg-indigo-50 hover:text-indigo-700"
                                >
                                  <StickyNote className="h-3 w-3" />
                                  Convert to Sticky Note
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
