import { prisma } from '../lib/prisma.js';
import { eventsHub } from '../realtime/eventsHub.js';
import { toSafeUser } from '../utils/sanitize.js';

export type NotificationType =
  | 'COMMENT_REPLY'
  | 'COMMENT_MENTION'
  | 'BOARD_COMMENT'
  | 'THREAD_RESOLVED'
  | 'THREAD_REOPENED';

export interface CreateNotificationInput {
  recipientId: string;
  actorId: string;
  type: NotificationType;
  boardId: string;
  commentId?: string | null;
  objectId?: string | null;
  message: string;
  dedupKey?: string;
}

export async function createAndDeliverNotification(input: CreateNotificationInput) {
  if (input.recipientId === input.actorId) {
    return null;
  }

  if (input.dedupKey) {
    const existing = await prisma.notification.findUnique({
      where: {
        recipientId_dedupKey: {
          recipientId: input.recipientId,
          dedupKey: input.dedupKey,
        },
      },
    });
    if (existing) {
      return null;
    }
  }

  const notification = await prisma.notification.create({
    data: {
      recipientId: input.recipientId,
      actorId: input.actorId,
      type: input.type,
      boardId: input.boardId,
      commentId: input.commentId ?? null,
      objectId: input.objectId ?? null,
      message: input.message,
      dedupKey: input.dedupKey ?? null,
    },
    include: {
      actor: true,
      board: { select: { id: true, title: true, workspaceId: true } },
    },
  });

  const unreadCount = await prisma.notification.count({
    where: { recipientId: input.recipientId, read: false },
  });

  const formatted = {
    id: notification.id,
    recipientId: notification.recipientId,
    actorId: notification.actorId,
    actor: toSafeUser(notification.actor),
    type: notification.type,
    boardId: notification.boardId,
    board: notification.board,
    commentId: notification.commentId,
    objectId: notification.objectId,
    message: notification.message,
    read: notification.read,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  };

  eventsHub.sendUserNotification(input.recipientId, formatted, unreadCount);
  return formatted;
}
