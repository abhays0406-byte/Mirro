import { Loader2, Send } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import type { MentionCandidate } from '../../types/comments';
import { Avatar } from '../Avatar';
import { RoleBadge } from '../RoleBadge';

interface MentionComposerProps {
  workspaceId: string;
  placeholder?: string;
  submitLabel?: string;
  isDark?: boolean;
  autoFocus?: boolean;
  initialValue?: string;
  onSubmit: (content: string, mentionIds: string[]) => Promise<void>;
  onCancel?: () => void;
}

export function MentionComposer({
  workspaceId,
  placeholder = 'Write a comment... Type @ to mention',
  submitLabel = 'Send',
  isDark = false,
  autoFocus = false,
  initialValue = '',
  onSubmit,
  onCancel,
}: MentionComposerProps) {
  const [content, setContent] = useState(initialValue);
  const [mentionsMap, setMentionsMap] = useState<Map<string, string>>(new Map());
  const [submitting, setSubmitting] = useState(false);

  // Autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIdx, setMentionStartIdx] = useState<number>(-1);
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (mentionQuery === null) {
      setCandidates([]);
      return;
    }

    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await api.workspaces.searchMembers(workspaceId, mentionQuery);
        if (active) {
          setCandidates(res.members);
          setActiveIndex(0);
        }
      } catch {
        if (active) setCandidates([]);
      }
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [mentionQuery, workspaceId]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setContent(val);

    const cursor = e.target.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const match = /(^|\s)@([A-Za-z0-9._-]*)$/.exec(beforeCursor);

    if (match) {
      setMentionQuery(match[2]);
      setMentionStartIdx(cursor - match[2].length - 1);
    } else {
      setMentionQuery(null);
      setMentionStartIdx(-1);
    }
  };

  const insertMention = (member: MentionCandidate) => {
    if (mentionStartIdx < 0) return;
    const cursor = textareaRef.current?.selectionStart ?? content.length;
    const before = content.slice(0, mentionStartIdx);
    const after = content.slice(cursor);
    const handle = `@${member.name} `;
    const next = `${before}${handle}${after}`;

    setContent(next);
    setMentionsMap((prev) => {
      const copy = new Map(prev);
      copy.set(member.id, member.name);
      return copy;
    });
    setMentionQuery(null);
    setMentionStartIdx(-1);
    setCandidates([]);

    setTimeout(() => {
      if (textareaRef.current) {
        const pos = before.length + handle.length;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(pos, pos);
      }
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && candidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % candidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(candidates[activeIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || submitting) return;

    const activeMentionIds = Array.from(mentionsMap.entries())
      .filter(([, name]) => trimmed.includes(`@${name}`))
      .map(([id]) => id);

    setSubmitting(true);
    try {
      await onSubmit(trimmed, activeMentionIds);
      setContent('');
      setMentionsMap(new Map());
      setMentionQuery(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative">
      {mentionQuery !== null && candidates.length > 0 && (
        <div
          className={`absolute bottom-full left-0 right-0 mb-1.5 max-h-48 overflow-y-auto rounded-xl border shadow-xl z-50 p-1 ${
            isDark
              ? 'border-slate-700 bg-slate-800 text-slate-100'
              : 'border-slate-200 bg-white text-slate-900'
          }`}
        >
          {candidates.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertMention(m);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                idx === activeIndex
                  ? 'bg-indigo-600 text-white'
                  : isDark
                    ? 'hover:bg-slate-700'
                    : 'hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Avatar name={m.name} avatar={m.avatar} size="sm" />
                <div className="min-w-0">
                  <p className="font-semibold truncate">{m.name}</p>
                  <p
                    className={`text-[10px] truncate ${
                      idx === activeIndex ? 'text-indigo-100' : 'text-slate-400'
                    }`}
                  >
                    {m.email}
                  </p>
                </div>
              </div>
              <RoleBadge role={m.role} />
            </button>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2">
        <textarea
          ref={textareaRef}
          autoFocus={autoFocus}
          rows={2}
          value={content}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full resize-none rounded-xl border px-3 py-2 text-xs leading-relaxed focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${
            isDark
              ? 'border-slate-700 bg-slate-800 text-slate-100 placeholder:text-slate-500'
              : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
          }`}
        />
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-slate-400">
            Type <code className="font-mono">@</code> to mention · Ctrl+Enter to send
          </span>
          <div className="flex items-center gap-1.5">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={!content.trim() || submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {submitLabel}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
