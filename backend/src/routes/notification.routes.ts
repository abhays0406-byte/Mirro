import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';

const router = Router();
router.use(authenticate);

const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

// GET /api/notifications
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, unreadOnly } = listNotificationsQuerySchema.parse(req.query);
    const skip = (page - 1) * limit;

    const where = {
      recipientId: req.user!.id,
      ...(unreadOnly ? { read: false } : {}),
    };

    const [rows, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        include: {
          actor: true,
          board: { select: { id: true, title: true, workspaceId: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: { recipientId: req.user!.id, read: false },
      }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        notifications: rows.map((n) => ({
          id: n.id,
          recipientId: n.recipientId,
          actorId: n.actorId,
          actor: toSafeUser(n.actor),
          type: n.type,
          boardId: n.boardId,
          board: n.board,
          commentId: n.commentId,
          objectId: n.objectId,
          message: n.message,
          read: n.read,
          readAt: n.readAt,
          createdAt: n.createdAt,
        })),
        unreadCount,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    });
  })
);

// GET /api/notifications/unread-count
router.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const unreadCount = await prisma.notification.count({
      where: { recipientId: req.user!.id, read: false },
    });

    res.status(200).json({
      success: true,
      data: { unreadCount },
    });
  })
);

// PATCH /api/notifications/read-all
router.patch(
  '/read-all',
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { recipientId: req.user!.id, read: false },
      data: { read: true, readAt: new Date() },
    });

    res.status(200).json({
      success: true,
      data: { unreadCount: 0 },
    });
  })
);

// PATCH /api/notifications/:notificationId/read
router.patch(
  '/:notificationId/read',
  asyncHandler(async (req, res) => {
    const notificationId = req.params.notificationId as string;

    const existing = await prisma.notification.findFirst({
      where: { id: notificationId, recipientId: req.user!.id },
    });

    if (!existing) {
      throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    }

    const updated = await prisma.notification.update({
      where: { id: notificationId },
      data: { read: true, readAt: existing.readAt ?? new Date() },
      include: {
        actor: true,
        board: { select: { id: true, title: true, workspaceId: true } },
      },
    });

    const unreadCount = await prisma.notification.count({
      where: { recipientId: req.user!.id, read: false },
    });

    res.status(200).json({
      success: true,
      data: {
        notification: {
          id: updated.id,
          recipientId: updated.recipientId,
          actorId: updated.actorId,
          actor: toSafeUser(updated.actor),
          type: updated.type,
          boardId: updated.boardId,
          board: updated.board,
          commentId: updated.commentId,
          objectId: updated.objectId,
          message: updated.message,
          read: updated.read,
          readAt: updated.readAt,
          createdAt: updated.createdAt,
        },
        unreadCount,
      },
    });
  })
);

// DELETE /api/notifications/:notificationId
router.delete(
  '/:notificationId',
  asyncHandler(async (req, res) => {
    const notificationId = req.params.notificationId as string;

    const existing = await prisma.notification.findFirst({
      where: { id: notificationId, recipientId: req.user!.id },
    });

    if (!existing) {
      throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    }

    await prisma.notification.delete({ where: { id: notificationId } });

    const unreadCount = await prisma.notification.count({
      where: { recipientId: req.user!.id, read: false },
    });

    res.status(200).json({
      success: true,
      data: { unreadCount },
    });
  })
);

export default router;
