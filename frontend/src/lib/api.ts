import type {
  Role,
  User,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types';
import type { AIJob } from '../types/ai';
import type { Board, BoardObject, BoardVersion } from '../types/board';
import type {
  CommentItem,
  MentionCandidate,
  NotificationItem,
} from '../types/comments';

import { resolveApiBase } from './urlConfig';

const ACCESS_TOKEN_KEY = 'mirro_access_token';
const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE_URL as string | undefined);

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getStoredAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function setStoredAccessToken(token: string | null): void {
  if (token) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        setStoredAccessToken(null);
        return null;
      }
      const json = await res.json();
      const newToken = json?.data?.accessToken as string | undefined;
      if (newToken) {
        setStoredAccessToken(newToken);
        return newToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retryOnAuth = true
): Promise<T> {
  const token = getStoredAccessToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  const targetUrl = `${API_BASE}${path}`;
  try {
    res = await fetch(targetUrl, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : 'Unknown fetch error';
    const errorName = err instanceof Error ? err.name : typeof err;
    console.error('[MIRRO API] Network or CORS error', {
      path,
      targetOrigin: API_BASE || (typeof window !== 'undefined' ? window.location.origin : ''),
      method: options.method || 'GET',
      errorName,
      message: rawMessage,
    });
    throw new ApiError(
      `Unable to reach the server (${rawMessage}). If the backend was sleeping, wait a few seconds and try again.`,
      0,
      'NETWORK_ERROR'
    );
  }

  if (res.status === 401 && retryOnAuth && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register') && !path.startsWith('/api/auth/refresh')) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return request<T>(path, options, false);
    }
  }

  const json = await res.json().catch(() => null);

  if (!res.ok) {
    const detailMsg = Array.isArray(json?.error?.details) ? json.error.details[0]?.message : undefined;
    const message = detailMsg || json?.error?.message || `Request failed with status ${res.status}`;
    const code = json?.error?.code || 'API_ERROR';
    console.error('[MIRRO API] Request failed', { path, status: res.status, code, message });
    throw new ApiError(message, res.status, code);
  }

  if (!json || typeof json !== 'object' || !('data' in json)) {
    console.error('[MIRRO API] Invalid JSON response', { path, status: res.status });
    throw new ApiError(
      'Received an unexpected response from the server. Please verify the API configuration.',
      res.status,
      'INVALID_RESPONSE'
    );
  }

  return json.data as T;
}

export const api = {
  auth: {
    register: (payload: { name: string; email: string; password: string }) =>
      request<{ user: User; accessToken: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    login: (payload: { email: string; password: string }) =>
      request<{ user: User; accessToken: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    refresh: () =>
      request<{ user: User; accessToken: string }>('/api/auth/refresh', {
        method: 'POST',
      }),
    logout: () =>
      request<{ message: string }>('/api/auth/logout', {
        method: 'POST',
      }),
    me: () => request<{ user: User }>('/api/auth/me'),
  },

  users: {
    updateProfile: (payload: { name?: string; avatar?: string | null }) =>
      request<{ user: User }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    changePassword: (payload: { currentPassword: string; newPassword: string }) =>
      request<{ message: string }>('/api/users/me/password', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  workspaces: {
    list: () => request<{ workspaces: Workspace[] }>('/api/workspaces'),
    create: (payload: { name: string; description?: string | null }) =>
      request<{ workspace: Workspace }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    get: (workspaceId: string) =>
      request<{ workspace: Workspace }>(`/api/workspaces/${workspaceId}`),
    update: (workspaceId: string, payload: { name?: string; description?: string | null }) =>
      request<{ workspace: Workspace }>(`/api/workspaces/${workspaceId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    delete: (workspaceId: string) =>
      request<{ message: string }>(`/api/workspaces/${workspaceId}`, {
        method: 'DELETE',
      }),
    transferOwnership: (workspaceId: string, newOwnerId: string) =>
      request<{ message: string }>(`/api/workspaces/${workspaceId}/transfer-ownership`, {
        method: 'POST',
        body: JSON.stringify({ newOwnerId }),
      }),
    updateMemberRole: (workspaceId: string, memberId: string, role: Role) =>
      request<{ member: WorkspaceMember }>(`/api/workspaces/${workspaceId}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    removeMember: (workspaceId: string, memberId: string) =>
      request<{ message: string }>(`/api/workspaces/${workspaceId}/members/${memberId}`, {
        method: 'DELETE',
      }),
    listInvitations: (workspaceId: string) =>
      request<{ invitations: WorkspaceInvitation[] }>(`/api/workspaces/${workspaceId}/invitations`),
    createInvitation: (workspaceId: string, payload: { email: string; role: Role }) =>
      request<{ invitation: WorkspaceInvitation }>(`/api/workspaces/${workspaceId}/invitations`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    revokeInvitation: (workspaceId: string, invitationId: string) =>
      request<{ message: string }>(
        `/api/workspaces/${workspaceId}/invitations/${invitationId}`,
        { method: 'DELETE' }
      ),
    searchMembers: (workspaceId: string, query: string) =>
      request<{ members: MentionCandidate[] }>(
        `/api/workspaces/${workspaceId}/members/search?q=${encodeURIComponent(query)}`
      ),
  },

  invitations: {
    my: () => request<{ invitations: WorkspaceInvitation[] }>('/api/invitations/my'),
    preview: (token: string) =>
      request<{ invitation: WorkspaceInvitation }>(`/api/invitations/${token}`),
    accept: (token: string) =>
      request<{ membership: WorkspaceMember; workspace: Workspace }>(
        `/api/invitations/${token}/accept`,
        { method: 'POST' }
      ),
  },

  boards: {
    list: (workspaceId: string) =>
      request<{ boards: Board[] }>(`/api/workspaces/${workspaceId}/boards`),
    create: (workspaceId: string, payload: { title: string }) =>
      request<{ board: Board }>(`/api/workspaces/${workspaceId}/boards`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    get: (boardId: string) => request<{ board: Board }>(`/api/boards/${boardId}`),
    update: (boardId: string, payload: { title?: string; thumbnailData?: string | null }) =>
      request<{ board: Board }>(`/api/boards/${boardId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    delete: (boardId: string) =>
      request<{ message: string }>(`/api/boards/${boardId}`, {
        method: 'DELETE',
      }),
    duplicate: (boardId: string) =>
      request<{ board: Board }>(`/api/boards/${boardId}/duplicate`, {
        method: 'POST',
      }),
  },

  boardObjects: {
    list: (boardId: string) =>
      request<{ objects: BoardObject[] }>(`/api/boards/${boardId}/objects`),
    create: (
      boardId: string,
      payload: Partial<BoardObject> & {
        type: BoardObject['type'];
        x: number;
        y: number;
        w: number;
        h: number;
      }
    ) =>
      request<{ object: BoardObject }>(`/api/boards/${boardId}/objects`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (boardId: string, objectId: string, payload: Partial<BoardObject>) =>
      request<{ object: BoardObject }>(`/api/boards/${boardId}/objects/${objectId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    delete: (boardId: string, objectId: string) =>
      request<{ message: string }>(`/api/boards/${boardId}/objects/${objectId}`, {
        method: 'DELETE',
      }),
    batch: (
      boardId: string,
      payload: {
        creates?: Array<
          Partial<BoardObject> & {
            id: string;
            type: BoardObject['type'];
            x: number;
            y: number;
            w: number;
            h: number;
          }
        >;
        updates?: Array<{ id: string; data: Partial<BoardObject> }>;
        deletes?: string[];
      }
    ) =>
      request<{ message: string }>(`/api/boards/${boardId}/objects/batch`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  versions: {
    list: (boardId: string, page = 1, limit = 20) =>
      request<{
        versions: BoardVersion[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/boards/${boardId}/versions?page=${page}&limit=${limit}`),
    create: (boardId: string, payload: { label: string; description?: string | null }) =>
      request<{ version: BoardVersion }>(`/api/boards/${boardId}/versions`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    preview: (boardId: string, versionId: string) =>
      request<{ version: BoardVersion; objects: BoardObject[] }>(
        `/api/boards/${boardId}/versions/${versionId}/preview`
      ),
    restore: (boardId: string, versionId: string) =>
      request<{ version: BoardVersion; objectCount: number }>(
        `/api/boards/${boardId}/versions/${versionId}/restore`,
        { method: 'POST' }
      ),
  },

  comments: {
    list: (boardId: string, params?: { page?: number; limit?: number; objectId?: string; filter?: 'all' | 'board' | 'object' }) => {
      const sp = new URLSearchParams();
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      if (params?.objectId) sp.set('objectId', params.objectId);
      if (params?.filter) sp.set('filter', params.filter);
      return request<{
        comments: CommentItem[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/boards/${boardId}/comments?${sp.toString()}`);
    },
    create: (
      boardId: string,
      payload: { content: string; objectId?: string | null; mentionIds?: string[] }
    ) =>
      request<{ comment: CommentItem }>(`/api/boards/${boardId}/comments`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (commentId: string, payload: { content: string; mentionIds?: string[] }) =>
      request<{ comment: CommentItem }>(`/api/comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    delete: (commentId: string) =>
      request<{ message: string }>(`/api/comments/${commentId}`, {
        method: 'DELETE',
      }),
    reply: (commentId: string, payload: { content: string; mentionIds?: string[] }) =>
      request<{ reply: CommentItem }>(`/api/comments/${commentId}/replies`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    resolve: (commentId: string) =>
      request<{ comment: CommentItem }>(`/api/comments/${commentId}/resolve`, {
        method: 'POST',
      }),
    reopen: (commentId: string) =>
      request<{ comment: CommentItem }>(`/api/comments/${commentId}/reopen`, {
        method: 'POST',
      }),
  },

  notifications: {
    list: (page = 1, limit = 20, unreadOnly = false) =>
      request<{
        notifications: NotificationItem[];
        unreadCount: number;
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/notifications?page=${page}&limit=${limit}&unreadOnly=${unreadOnly}`),
    unreadCount: () => request<{ unreadCount: number }>('/api/notifications/unread-count'),
    markRead: (notificationId: string) =>
      request<{ notification: NotificationItem; unreadCount: number }>(
        `/api/notifications/${notificationId}/read`,
        { method: 'PATCH' }
      ),
    markAllRead: () =>
      request<{ unreadCount: number }>('/api/notifications/read-all', {
        method: 'PATCH',
      }),
    delete: (notificationId: string) =>
      request<{ unreadCount: number }>(`/api/notifications/${notificationId}`, {
        method: 'DELETE',
      }),
  },

  ai: {
    cluster: (boardId: string, noteIds: string[]) =>
      request<{ job: AIJob }>(`/api/boards/${boardId}/ai/cluster`, {
        method: 'POST',
        body: JSON.stringify({ noteIds }),
      }),
    diagram: (boardId: string, prompt: string) =>
      request<{ job: AIJob }>(`/api/boards/${boardId}/ai/diagram`, {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      }),
    summarize: (boardId: string) =>
      request<{ job: AIJob }>(`/api/boards/${boardId}/ai/summarize`, {
        method: 'POST',
      }),
    listJobs: (boardId: string) =>
      request<{ jobs: AIJob[] }>(`/api/boards/${boardId}/ai/jobs`),
    getJob: (jobId: string) => request<{ job: AIJob }>(`/api/ai/jobs/${jobId}`),
    cancelJob: (jobId: string) =>
      request<{ job: AIJob }>(`/api/ai/jobs/${jobId}/cancel`, { method: 'POST' }),
    retryJob: (jobId: string) =>
      request<{ job: AIJob }>(`/api/ai/jobs/${jobId}/retry`, { method: 'POST' }),
  },
};
