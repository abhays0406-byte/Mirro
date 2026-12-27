import { create } from 'zustand';
import { api, getStoredAccessToken } from '../lib/api';
import type { AIJob } from '../types/ai';
import type { CommentItem, NotificationItem } from '../types/comments';

interface RealtimeEventsState {
  ws: WebSocket | null;
  connected: boolean;
  activeBoardId: string | null;
  comments: CommentItem[];
  commentsLoading: boolean;
  aiJobs: AIJob[];
  notifications: NotificationItem[];
  notificationsLoading: boolean;
  unreadCount: number;
  hasUnreadBoardComments: boolean;

  connectEvents: () => void;
  disconnectEvents: () => void;
  subscribeBoard: (boardId: string) => void;
  unsubscribeBoard: (boardId: string) => void;
  clearUnreadBoardComments: () => void;

  loadComments: (boardId: string) => Promise<void>;
  loadAIJobs: (boardId: string) => Promise<void>;
  upsertAIJob: (job: AIJob) => void;
  loadNotifications: () => Promise<void>;
  loadUnreadCount: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
}

let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

export const useRealtimeEventsStore = create<RealtimeEventsState>((set, get) => ({
  ws: null,
  connected: false,
  activeBoardId: null,
  comments: [],
  commentsLoading: false,
  aiJobs: [],
  notifications: [],
  notificationsLoading: false,
  unreadCount: 0,
  hasUnreadBoardComments: false,

  connectEvents: () => {
    const existing = get().ws;
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const token = getStoredAccessToken();
    if (!token) return;

    const envWsBase = (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.replace(/\/$/, '');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsOrigin = envWsBase || `${protocol}//${window.location.host}`;
    const ws = new WebSocket(`${wsOrigin}/ws/events?token=${encodeURIComponent(token)}`);

    ws.onopen = () => {
      set({ ws, connected: true });
      const boardId = get().activeBoardId;
      if (boardId) {
        ws.send(JSON.stringify({ type: 'subscribe_board', boardId }));
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as { type: string; payload: any };
        if (!msg?.type) return;

        switch (msg.type) {
          case 'notification:created': {
            const { notification, unreadCount } = msg.payload as {
              notification: NotificationItem;
              unreadCount: number;
            };
            set((state) => ({
              unreadCount,
              notifications: state.notifications.some((n) => n.id === notification.id)
                ? state.notifications
                : [notification, ...state.notifications],
            }));
            break;
          }

          case 'comment:created': {
            const { comment } = msg.payload as { comment: CommentItem };
            if (comment.boardId !== get().activeBoardId) break;
            set((state) => ({
              hasUnreadBoardComments: true,
              comments: state.comments.some((c) => c.id === comment.id)
                ? state.comments
                : [comment, ...state.comments],
            }));
            break;
          }

          case 'comment:updated':
          case 'comment:resolved':
          case 'comment:reopened': {
            const { comment } = msg.payload as { comment: CommentItem };
            if (comment.boardId !== get().activeBoardId) break;
            set((state) => ({
              comments: state.comments.map((c) =>
                c.id === comment.id
                  ? comment
                  : {
                      ...c,
                      replies: c.replies.map((r) => (r.id === comment.id ? comment : r)),
                    }
              ),
            }));
            break;
          }

          case 'comment:reply_created': {
            const { reply, parentId, boardId } = msg.payload as {
              reply: CommentItem;
              parentId: string;
              boardId: string;
            };
            if (boardId !== get().activeBoardId) break;
            set((state) => ({
              hasUnreadBoardComments: true,
              comments: state.comments.map((c) => {
                if (c.id !== parentId) return c;
                if (c.replies.some((r) => r.id === reply.id)) return c;
                const nextReplies = [...c.replies, reply];
                return { ...c, replies: nextReplies, replyCount: nextReplies.length };
              }),
            }));
            break;
          }

          case 'comment:deleted': {
            const { commentId, parentId, boardId } = msg.payload as {
              commentId: string;
              parentId: string | null;
              boardId: string;
            };
            if (boardId !== get().activeBoardId) break;
            set((state) => ({
              comments: parentId
                ? state.comments.map((c) => {
                    if (c.id !== parentId) return c;
                    const nextReplies = c.replies.filter((r) => r.id !== commentId);
                    return { ...c, replies: nextReplies, replyCount: nextReplies.length };
                  })
                : state.comments.filter((c) => c.id !== commentId),
            }));
            break;
          }

          case 'ai:job_queued':
          case 'ai:job_started':
          case 'ai:job_progress':
          case 'ai:job_completed':
          case 'ai:job_failed':
          case 'ai:job_cancelled': {
            const { job } = msg.payload as { job: AIJob };
            if (job.boardId !== get().activeBoardId) break;
            get().upsertAIJob(job);
            break;
          }
        }
      } catch {
        // Ignore malformed event
      }
    };

    ws.onclose = () => {
      set({ ws: null, connected: false });
      if (getStoredAccessToken() && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          get().connectEvents();
        }, 3000);
      }
    };

    set({ ws });
  },

  disconnectEvents: () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const ws = get().ws;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
    set({ ws: null, connected: false, activeBoardId: null, comments: [] });
  },

  subscribeBoard: (boardId) => {
    set({ activeBoardId: boardId, hasUnreadBoardComments: false });
    const ws = get().ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'subscribe_board', boardId }));
    } else {
      get().connectEvents();
    }
  },

  unsubscribeBoard: (boardId) => {
    const ws = get().ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'unsubscribe_board', boardId }));
    }
    if (get().activeBoardId === boardId) {
      set({ activeBoardId: null, comments: [] });
    }
  },

  clearUnreadBoardComments: () => set({ hasUnreadBoardComments: false }),

  loadComments: async (boardId) => {
    set({ commentsLoading: true });
    try {
      const res = await api.comments.list(boardId, { page: 1, limit: 50 });
      set({ comments: res.comments });
    } finally {
      set({ commentsLoading: false });
    }
  },

  loadAIJobs: async (boardId) => {
    try {
      const res = await api.ai.listJobs(boardId);
      set({ aiJobs: res.jobs });
    } catch {
      // Ignore silent load errors
    }
  },

  upsertAIJob: (job) => {
    set((state) => {
      const exists = state.aiJobs.some((j) => j.id === job.id);
      return {
        aiJobs: exists
          ? state.aiJobs.map((j) => (j.id === job.id ? job : j))
          : [job, ...state.aiJobs],
      };
    });
  },

  loadNotifications: async () => {
    set({ notificationsLoading: true });
    try {
      const res = await api.notifications.list(1, 20);
      set({ notifications: res.notifications, unreadCount: res.unreadCount });
    } finally {
      set({ notificationsLoading: false });
    }
  },

  loadUnreadCount: async () => {
    try {
      const res = await api.notifications.unreadCount();
      set({ unreadCount: res.unreadCount });
    } catch {
      // Ignore silent background poll errors
    }
  },

  markNotificationRead: async (notificationId) => {
    const res = await api.notifications.markRead(notificationId);
    set((state) => ({
      unreadCount: res.unreadCount,
      notifications: state.notifications.map((n) =>
        n.id === notificationId ? res.notification : n
      ),
    }));
  },

  markAllNotificationsRead: async () => {
    await api.notifications.markAllRead();
    set((state) => ({
      unreadCount: 0,
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
    }));
  },

  deleteNotification: async (notificationId) => {
    const res = await api.notifications.delete(notificationId);
    set((state) => ({
      unreadCount: res.unreadCount,
      notifications: state.notifications.filter((n) => n.id !== notificationId),
    }));
  },
}));
