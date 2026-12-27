import {
  CheckCircle2,
  CornerDownRight,
  Crosshair,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, ApiError } from '../../lib/api';
import { useBoardStore } from '../../store/useBoardStore';
import { useRealtimeEventsStore } from '../../store/useRealtimeEventsStore';
import type { Role } from '../../types';
import type { CommentItem } from '../../types/comments';
import { Avatar } from '../Avatar';
import { MentionComposer } from './MentionComposer';

interface CommentsSidebarProps {
  boardId: string;
  workspaceId: string;
  myRole: Role;
  stageSize: { width: number; height: number };
  isOpen: boolean;
  initialCommentId?: string | null;
  onClose: () => void;
}

function renderSafeContent(content: string, mentions: CommentItem['mentions']): React.ReactNode {
  if (!mentions || mentions.length === 0) return content;

  const names = mentions.map((m) => m.user.name).filter(Boolean);
  if (names.length === 0) return content;

  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(@(?:${escaped.join('|')}))`, 'g');
  const parts = content.split(regex);

  return parts.map((part, idx) => {
    if (part.startsWith('@') && names.some((n) => part === `@${n}`)) {
      return (
        <span
          key={idx}
          className="rounded-md bg-indigo-50 px-1 py-0.5 font-semibold text-indigo-700"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function CommentsSidebar({
  boardId,
  workspaceId,
  myRole,
  stageSize,
  isOpen,
  initialCommentId,
  onClose,
}: CommentsSidebarProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const theme = useBoardStore((s) => s.theme);
  const objects = useBoardStore((s) => s.objects);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const focusObject = useBoardStore((s) => s.focusObject);

  const comments = useRealtimeEventsStore((s) => s.comments);
  const commentsLoading = useRealtimeEventsStore((s) => s.commentsLoading);
  const clearUnreadBoardComments = useRealtimeEventsStore((s) => s.clearUnreadBoardComments);

  const [tab, setTab] = useState<'all' | 'board' | 'object'>('all');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(true);

  const isDark = theme === 'dark';
  const canCreate = myRole !== 'VIEWER';
  const canResolve = myRole === 'OWNER' || myRole === 'EDITOR';
  const selectedObjectId = selectedIds.length === 1 ? selectedIds[0] : null;

  useEffect(() => {
    if (isOpen) {
      clearUnreadBoardComments();
    }
  }, [isOpen, clearUnreadBoardComments]);

  const filteredComments = useMemo(() => {
    return comments.filter((c) => {
      if (!showResolved && c.resolved) return false;
      if (tab === 'board') return !c.objectId;
      if (tab === 'object') {
        if (selectedObjectId) return c.objectId === selectedObjectId;
        return Boolean(c.objectId);
      }
      return true;
    });
  }, [comments, tab, selectedObjectId, showResolved]);

  const handleCreate = async (content: string, mentionIds: string[]) => {
    try {
      await api.comments.create(boardId, {
        content,
        objectId: tab === 'object' ? selectedObjectId : null,
        mentionIds,
      });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to post comment', 'error');
      throw err;
    }
  };

  const handleReply = async (parentId: string, content: string, mentionIds: string[]) => {
    try {
      await api.comments.reply(parentId, { content, mentionIds });
      setReplyingToId(null);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to post reply', 'error');
      throw err;
    }
  };

  const handleEdit = async (commentId: string, content: string, mentionIds: string[]) => {
    try {
      await api.comments.update(commentId, { content, mentionIds });
      setEditingId(null);
      showToast('Comment updated', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to update comment', 'error');
      throw err;
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await api.comments.delete(commentId);
      showToast('Comment deleted', 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to delete comment', 'error');
    }
  };

  const handleResolveToggle = async (comment: CommentItem) => {
    try {
      if (comment.resolved) {
        await api.comments.reopen(comment.id);
        showToast('Thread reopened', 'info');
      } else {
        await api.comments.resolve(comment.id);
        showToast('Thread resolved', 'success');
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Action failed', 'error');
    }
  };

  const handleFocusObject = (objectId: string) => {
    const ok = focusObject(objectId, stageSize.width, stageSize.height);
    if (!ok) {
      showToast('The attached object has been deleted from this board', 'info');
    }
  };

  if (!isOpen) return null;

  const panelBg = isDark
    ? 'border-slate-800 bg-slate-900 text-slate-100'
    : 'border-slate-200 bg-white text-slate-900';

  return (
    <aside
      className={`fixed inset-y-0 right-0 z-40 w-full max-w-md border-l shadow-2xl flex flex-col ${panelBg}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold">Comments ({comments.length})</h2>
            <p className="text-[11px] text-slate-500">
              Discuss the board or specific canvas objects
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="Close comments"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-2.5">
        <div className="flex gap-1.5">
          {([
            { id: 'all', label: 'All' },
            { id: 'board', label: 'Board' },
            { id: 'object', label: selectedObjectId ? 'Selected Object' : 'Objects' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'bg-indigo-600 text-white'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(e) => setShowResolved(e.target.checked)}
            className="rounded border-slate-300 accent-indigo-600"
          />
          Resolved
        </label>
      </div>

      {/* Composer */}
      {canCreate ? (
        <div className="border-b border-slate-200/70 p-4">
          {tab === 'object' && !selectedObjectId ? (
            <p className="text-xs text-slate-500 text-center py-2">
              Select an object on the canvas to attach a new object comment, or switch to{' '}
              <strong>Board</strong> tab.
            </p>
          ) : (
            <MentionComposer
              workspaceId={workspaceId}
              placeholder={
                tab === 'object' && selectedObjectId
                  ? 'Comment on selected object... (@ to mention)'
                  : 'Comment on board... (@ to mention)'
              }
              isDark={isDark}
              onSubmit={handleCreate}
            />
          )}
        </div>
      ) : (
        <div className="border-b border-slate-200/70 px-5 py-2.5 text-xs text-amber-700 bg-amber-50/70">
          Viewers have read-only access to comments.
        </div>
      )}

      {/* Comments List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {commentsLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
          </div>
        ) : filteredComments.length === 0 ? (
          <div className="py-12 text-center">
            <MessageSquare className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm font-medium">No comments yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Start a discussion or @mention a teammate above.
            </p>
          </div>
        ) : (
          filteredComments.map((c) => {
            const attachedObj = c.objectId ? objects[c.objectId] : null;
            const isHighlighted = initialCommentId === c.id;
            const isAuthor = c.authorId === user?.id;
            const canDelete = isAuthor || myRole === 'OWNER';

            return (
              <div
                key={c.id}
                className={`rounded-2xl border p-4 space-y-3 transition-all ${
                  isHighlighted
                    ? 'ring-2 ring-indigo-500 border-indigo-300'
                    : c.resolved
                      ? isDark
                        ? 'border-slate-800 bg-slate-800/30 opacity-75'
                        : 'border-slate-200 bg-slate-50/70 opacity-80'
                      : isDark
                        ? 'border-slate-800 bg-slate-800/50'
                        : 'border-slate-200 bg-white shadow-2xs'
                }`}
              >
                {/* Object link badge */}
                {c.objectId && (
                  <button
                    type="button"
                    onClick={() => handleFocusObject(c.objectId!)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                      attachedObj
                        ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    {attachedObj
                      ? `Attached to ${attachedObj.type}`
                      : 'Attached object was deleted'}
                  </button>
                )}

                {/* Author Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={c.author.name} avatar={c.author.avatar} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{c.author.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {new Date(c.createdAt).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {canResolve && (
                      <button
                        type="button"
                        onClick={() => void handleResolveToggle(c)}
                        title={c.resolved ? 'Reopen thread' : 'Resolve thread'}
                        className={`rounded-lg p-1.5 transition-colors ${
                          c.resolved
                            ? 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100'
                            : 'text-slate-400 hover:bg-slate-100 hover:text-emerald-600'
                        }`}
                      >
                        {c.resolved ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    {isAuthor && canCreate && (
                      <button
                        type="button"
                        onClick={() => setEditingId(editingId === c.id ? null : c.id)}
                        title="Edit comment"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canDelete && canCreate && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(c.id)}
                        title="Delete comment"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Body */}
                {editingId === c.id ? (
                  <MentionComposer
                    workspaceId={workspaceId}
                    initialValue={c.content}
                    submitLabel="Save"
                    isDark={isDark}
                    autoFocus
                    onSubmit={(content, mentionIds) => handleEdit(c.id, content, mentionIds)}
                    onCancel={() => setEditingId(null)}
                  />
                ) : (
                  <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                    {renderSafeContent(c.content, c.mentions)}
                  </p>
                )}

                {c.resolved && (
                  <div className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" />
                    Resolved {c.resolvedBy ? `by ${c.resolvedBy.name}` : ''}
                  </div>
                )}

                {/* Replies */}
                {c.replies.length > 0 && (
                  <div className="ml-3 border-l-2 border-slate-200/80 pl-3 space-y-2.5 pt-1">
                    {c.replies.map((r) => {
                      const isReplyAuthor = r.authorId === user?.id;
                      return (
                        <div key={r.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar name={r.author.name} avatar={r.author.avatar} size="sm" />
                              <span className="text-[11px] font-semibold truncate">
                                {r.author.name}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {new Date(r.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            {(isReplyAuthor || myRole === 'OWNER') && canCreate && (
                              <button
                                type="button"
                                onClick={() => void handleDelete(r.id)}
                                className="rounded p-1 text-slate-400 hover:text-rose-600"
                                title="Delete reply"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                            {renderSafeContent(r.content, r.mentions)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Reply action / composer */}
                {canCreate && (
                  <div>
                    {replyingToId === c.id ? (
                      <MentionComposer
                        workspaceId={workspaceId}
                        placeholder="Write a reply... (@ to mention)"
                        submitLabel="Reply"
                        isDark={isDark}
                        autoFocus
                        onSubmit={(content, mentionIds) =>
                          handleReply(c.id, content, mentionIds)
                        }
                        onCancel={() => setReplyingToId(null)}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReplyingToId(c.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600 transition-colors"
                      >
                        <CornerDownRight className="h-3 w-3" />
                        Reply {c.replyCount > 0 ? `(${c.replyCount})` : ''}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
