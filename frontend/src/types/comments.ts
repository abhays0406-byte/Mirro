import type { Role, User } from './index';

export interface CommentMentionItem {
  id: string;
  userId: string;
  user: User;
}

export interface CommentItem {
  id: string;
  boardId: string;
  objectId: string | null;
  parentId: string | null;
  authorId: string;
  author: User;
  content: string;
  resolved: boolean;
  resolvedById: string | null;
  resolvedBy: User | null;
  resolvedAt: string | null;
  mentions: CommentMentionItem[];
  replies: CommentItem[];
  replyCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MentionCandidate {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  role: Role;
}

export type NotificationType =
  | 'COMMENT_REPLY'
  | 'COMMENT_MENTION'
  | 'BOARD_COMMENT'
  | 'THREAD_RESOLVED'
  | 'THREAD_REOPENED';

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actor: User;
  type: NotificationType;
  boardId: string;
  board?: { id: string; title: string; workspaceId: string };
  commentId: string | null;
  objectId: string | null;
  message: string;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}
