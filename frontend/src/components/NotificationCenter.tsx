import { Bell, CheckCheck, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useRealtimeEventsStore } from '../store/useRealtimeEventsStore';
import type { NotificationItem } from '../types/comments';
import { Avatar } from './Avatar';

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

export function NotificationCenter({ isDark = false }: { isDark?: boolean }) {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const notifications = useRealtimeEventsStore((s) => s.notifications);
  const notificationsLoading = useRealtimeEventsStore((s) => s.notificationsLoading);
  const unreadCount = useRealtimeEventsStore((s) => s.unreadCount);
  const connectEvents = useRealtimeEventsStore((s) => s.connectEvents);
  const loadNotifications = useRealtimeEventsStore((s) => s.loadNotifications);
  const loadUnreadCount = useRealtimeEventsStore((s) => s.loadUnreadCount);
  const markNotificationRead = useRealtimeEventsStore((s) => s.markNotificationRead);
  const markAllNotificationsRead = useRealtimeEventsStore((s) => s.markAllNotificationsRead);
  const deleteNotification = useRealtimeEventsStore((s) => s.deleteNotification);

  useEffect(() => {
    if (!isAuthenticated) return;
    connectEvents();
    void loadUnreadCount();
  }, [isAuthenticated, connectEvents, loadUnreadCount]);

  useEffect(() => {
    if (open && isAuthenticated) {
      void loadNotifications();
    }
  }, [open, isAuthenticated, loadNotifications]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenNotification = async (n: NotificationItem) => {
    if (!n.read) {
      await markNotificationRead(n.id);
    }
    setOpen(false);
    const params = new URLSearchParams();
    if (n.objectId) params.set('objectId', n.objectId);
    if (n.commentId) params.set('commentId', n.commentId);
    const qs = params.toString();
    navigate(`/boards/${n.boardId}${qs ? `?${qs}` : ''}`);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Notifications"
        aria-label="Notifications"
        className={`relative rounded-xl p-2 transition-colors ${
          isDark
            ? 'text-slate-300 hover:bg-slate-800'
            : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className={`absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border shadow-2xl z-50 overflow-hidden ${
            isDark
              ? 'border-slate-800 bg-slate-900 text-slate-100'
              : 'border-slate-200 bg-white text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between border-b border-slate-200/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Notifications</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllNotificationsRead()}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-200/50">
            {notificationsLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Bell className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-sm font-medium">You&apos;re all caught up</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Mentions, replies, and thread updates will appear here.
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`group flex items-start gap-3 px-4 py-3 transition-colors cursor-pointer ${
                    !n.read
                      ? isDark
                        ? 'bg-indigo-950/30 hover:bg-indigo-950/50'
                        : 'bg-indigo-50/50 hover:bg-indigo-50/80'
                      : isDark
                        ? 'hover:bg-slate-800/60'
                        : 'hover:bg-slate-50'
                  }`}
                  onClick={() => void handleOpenNotification(n)}
                >
                  <Avatar name={n.actor.name} avatar={n.actor.avatar} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs leading-relaxed">
                      <span className="font-medium">{n.message}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {formatRelativeTime(n.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!n.read && (
                      <span
                        className="h-2 w-2 rounded-full bg-indigo-600"
                        title="Unread"
                      />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteNotification(n.id);
                      }}
                      title="Delete notification"
                      className="rounded-lg p-1 text-slate-400 opacity-0 group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 transition-all"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
