import { Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { eventsHub } from '../realtime/eventsHub.js';
import { createAndDeliverNotification } from '../services/notificationService.js';
import { assertBoardAccess } from '../utils/boardAccess.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';

const createCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Comment cannot be empty')
    .max(4000, 'Comment must be at most 4000 characters'),
  objectId: z.string().min(1).max(120).optional().nullable(),
  mentionIds: z.array(z.string().uuid()).max(20).optional().default([]),
});

const updateCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Comment cannot be empty')
    .max(4000, 'Comment must be at most 4000 characters'),
  mentionIds: z.array(z.string().uuid()).max(20).optional(),
});

const listCommentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(30),
  objectId: z.string().optional(),
  filter: z.enum(['all', 'board', 'object']).optional().default('all'),
});

const commentInclude = {
  author: true,
  resolvedBy: true,
  mentions: {
    include: { mentionedUser: true },
  },
  replies: {
    include: {
      author: true,
      mentions: {
        include: { mentionedUser: true },
      },
    },
    orderBy: { createdAt: 'asc' as const },
  },
};

function formatComment(c: any): any {
  return {
    id: c.id,
    boardId: c.boardId,
    objectId: c.objectId,
    parentId: c.parentId,
    authorId: c.authorId,
    author: toSafeUser(c.author),
    content: c.content,
    resolved: c.resolved,
    resolvedById: c.resolvedById,
    resolvedBy: c.resolvedBy ? toSafeUser(c.resolvedBy) : null,
    resolvedAt: c.resolvedAt,
    mentions: (c.mentions || []).map((m: any) => ({
      id: m.id,
      userId: m.mentionedUserId,
      user: toSafeUser(m.mentionedUser),
    })),
    replies: Array.isArray(c.replies) ? c.replies.map(formatComment) : [],
    replyCount: Array.isArray(c.replies) ? c.replies.length : 0,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

async function validateWorkspaceMentions(workspaceId: string, mentionIds: string[]) {
  const uniqueIds = Array.from(new Set(mentionIds));
  if (uniqueIds.length === 0) return [];

  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      userId: { in: uniqueIds },
    },
    select: { userId: true },
  });

  if (members.length !== uniqueIds.length) {
    throw new AppError(
      'One or more mentioned users are not members of this workspace',
      400,
      'INVALID_MENTION'
    );
  }
  return uniqueIds;
}

export const boardCommentsRouter = Router({ mergeParams: true });
boardCommentsRouter.use(authenticate);

// GET /api/boards/:boardId/comments (any workspace member)
boardCommentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    await assertBoardAccess(boardId, req.user!.id);

    const { page, limit, objectId, filter } = listCommentsQuerySchema.parse(req.query);
    const skip = (page - 1) * limit;

    const where: any = {
      boardId,
      parentId: null,
    };

    if (objectId) {
      where.objectId = objectId;
    } else if (filter === 'board') {
      where.objectId = null;
    } else if (filter === 'object') {
      where.objectId = { not: null };
    }

    const [rows, total] = await Promise.all([
      prisma.comment.findMany({
        where,
        include: commentInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.comment.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        comments: rows.map(formatComment),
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

// POST /api/boards/:boardId/comments (OWNER, EDITOR, COMMENTER)
boardCommentsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const boardId = req.params.boardId as string;
    const { board } = await assertBoardAccess(boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
      Role.COMMENTER,
    ]);
    const data = createCommentSchema.parse(req.body);
    const validMentionIds = await validateWorkspaceMentions(
      board.workspaceId,
      data.mentionIds
    );

    const created = await prisma.comment.create({
      data: {
        boardId,
        objectId: data.objectId || null,
        authorId: req.user!.id,
        content: data.content,
        ...(validMentionIds.length > 0
          ? {
              mentions: {
                create: validMentionIds.map((uid) => ({ mentionedUserId: uid })),
              },
            }
          : {}),
      },
      include: commentInclude,
    });

    const formatted = formatComment(created);
    eventsHub.broadcastBoardEvent(boardId, 'comment:created', { comment: formatted });

    // Notify mentioned users
    const notified = new Set<string>([req.user!.id]);
    for (const uid of validMentionIds) {
      if (notified.has(uid)) continue;
      notified.add(uid);
      await createAndDeliverNotification({
        recipientId: uid,
        actorId: req.user!.id,
        type: 'COMMENT_MENTION',
        boardId,
        commentId: created.id,
        objectId: created.objectId,
        message: `${req.user!.name} mentioned you in a comment on "${board.title}"`,
        dedupKey: `mention:${created.id}:${uid}`,
      });
    }

    // Notify board creator if not already notified
    if (!notified.has(board.createdById)) {
      await createAndDeliverNotification({
        recipientId: board.createdById,
        actorId: req.user!.id,
        type: 'BOARD_COMMENT',
        boardId,
        commentId: created.id,
        objectId: created.objectId,
        message: `${req.user!.name} commented on "${board.title}"`,
        dedupKey: `board_comment:${created.id}:${board.createdById}`,
      });
    }

    res.status(201).json({
      success: true,
      data: { comment: formatted },
    });
  })
);

export const commentsRouter = Router();
commentsRouter.use(authenticate);

// GET /api/comments/:commentId
commentsRouter.get(
  '/:commentId',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId as string;
    const existing = await prisma.comment.findUnique({
      where: { id: commentId },
      include: commentInclude,
    });
    if (!existing) {
      throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
    }

    await assertBoardAccess(existing.boardId, req.user!.id);

    res.status(200).json({
      success: true,
      data: { comment: formatComment(existing) },
    });
  })
);

// PATCH /api/comments/:commentId (author only, non-viewer)
commentsRouter.patch(
  '/:commentId',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId as string;
    const existing = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!existing) {
      throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
    }

    const { board } = await assertBoardAccess(existing.boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
      Role.COMMENTER,
    ]);

    if (existing.authorId !== req.user!.id) {
      throw new AppError('You can only edit your own comments', 403, 'FORBIDDEN');
    }

    const data = updateCommentSchema.parse(req.body);
    let validMentionIds: string[] | undefined;
    if (data.mentionIds !== undefined) {
      validMentionIds = await validateWorkspaceMentions(board.workspaceId, data.mentionIds);
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (validMentionIds !== undefined) {
        await tx.commentMention.deleteMany({ where: { commentId } });
        if (validMentionIds.length > 0) {
          await tx.commentMention.createMany({
            data: validMentionIds.map((uid) => ({
              commentId,
              mentionedUserId: uid,
            })),
          });
        }
      }

      return tx.comment.update({
        where: { id: commentId },
        data: { content: data.content },
        include: commentInclude,
      });
    });

    const formatted = formatComment(updated);
    eventsHub.broadcastBoardEvent(existing.boardId, 'comment:updated', { comment: formatted });

    res.status(200).json({
      success: true,
      data: { comment: formatted },
    });
  })
);

// DELETE /api/comments/:commentId (author or OWNER)
commentsRouter.delete(
  '/:commentId',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId as string;
    const existing = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!existing) {
      throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
    }

    const { role } = await assertBoardAccess(existing.boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
      Role.COMMENTER,
    ]);

    if (existing.authorId !== req.user!.id && role !== Role.OWNER) {
      throw new AppError('You can only delete your own comments', 403, 'FORBIDDEN');
    }

    await prisma.comment.delete({ where: { id: commentId } });

    eventsHub.broadcastBoardEvent(existing.boardId, 'comment:deleted', {
      commentId,
      parentId: existing.parentId,
      boardId: existing.boardId,
    });

    res.status(200).json({
      success: true,
      data: { message: 'Comment deleted successfully' },
    });
  })
);

// POST /api/comments/:commentId/replies (OWNER, EDITOR, COMMENTER)
commentsRouter.post(
  '/:commentId/replies',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId as string;
    const parent = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!parent) {
      throw new AppError('Parent comment not found', 404, 'COMMENT_NOT_FOUND');
    }

    const rootParentId = parent.parentId || parent.id;
    const { board } = await assertBoardAccess(parent.boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
      Role.COMMENTER,
    ]);

    const data = createCommentSchema.parse(req.body);
    const validMentionIds = await validateWorkspaceMentions(
      board.workspaceId,
      data.mentionIds
    );

    const reply = await prisma.comment.create({
      data: {
        boardId: parent.boardId,
        objectId: parent.objectId,
        parentId: rootParentId,
        authorId: req.user!.id,
        content: data.content,
        ...(validMentionIds.length > 0
          ? {
              mentions: {
                create: validMentionIds.map((uid) => ({ mentionedUserId: uid })),
              },
            }
          : {}),
      },
      include: commentInclude,
    });

    const formatted = formatComment(reply);
    eventsHub.broadcastBoardEvent(parent.boardId, 'comment:reply_created', {
      reply: formatted,
      parentId: rootParentId,
      boardId: parent.boardId,
    });

    const notified = new Set<string>([req.user!.id]);
    for (const uid of validMentionIds) {
      if (notified.has(uid)) continue;
      notified.add(uid);
      await createAndDeliverNotification({
        recipientId: uid,
        actorId: req.user!.id,
        type: 'COMMENT_MENTION',
        boardId: parent.boardId,
        commentId: rootParentId,
        objectId: parent.objectId,
        message: `${req.user!.name} mentioned you in a reply on "${board.title}"`,
        dedupKey: `mention:${reply.id}:${uid}`,
      });
    }

    if (!notified.has(parent.authorId)) {
      await createAndDeliverNotification({
        recipientId: parent.authorId,
        actorId: req.user!.id,
        type: 'COMMENT_REPLY',
        boardId: parent.boardId,
        commentId: rootParentId,
        objectId: parent.objectId,
        message: `${req.user!.name} replied to your comment on "${board.title}"`,
        dedupKey: `reply:${reply.id}:${parent.authorId}`,
      });
    }

    res.status(201).json({
      success: true,
      data: { reply: formatted },
    });
  })
);

// POST /api/comments/:commentId/resolve (OWNER, EDITOR)
commentsRouter.post(
  '/:commentId/resolve',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId as string;
    const existing = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!existing) {
      throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
    }

    const { board } = await assertBoardAccess(existing.boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
    ]);

    const updated = await prisma.comment.update({
      where: { id: commentId },
      data: {
        resolved: true,
        resolvedById: req.user!.id,
        resolvedAt: new Date(),
      },
      include: commentInclude,
    });

    const formatted = formatComment(updated);
    eventsHub.broadcastBoardEvent(existing.boardId, 'comment:resolved', { comment: formatted });

    await createAndDeliverNotification({
      recipientId: existing.authorId,
      actorId: req.user!.id,
      type: 'THREAD_RESOLVED',
      boardId: existing.boardId,
      commentId: existing.id,
      objectId: existing.objectId,
      message: `${req.user!.name} resolved your comment thread on "${board.title}"`,
      dedupKey: `resolved:${existing.id}:${updated.resolvedAt?.getTime()}`,
    });

    res.status(200).json({
      success: true,
      data: { comment: formatted },
    });
  })
);

// POST /api/comments/:commentId/reopen (OWNER, EDITOR)
commentsRouter.post(
  '/:commentId/reopen',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId as string;
    const existing = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!existing) {
      throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
    }

    const { board } = await assertBoardAccess(existing.boardId, req.user!.id, [
      Role.OWNER,
      Role.EDITOR,
    ]);

    const updated = await prisma.comment.update({
      where: { id: commentId },
      data: {
        resolved: false,
        resolvedById: null,
        resolvedAt: null,
      },
      include: commentInclude,
    });

    const formatted = formatComment(updated);
    eventsHub.broadcastBoardEvent(existing.boardId, 'comment:reopened', { comment: formatted });

    await createAndDeliverNotification({
      recipientId: existing.authorId,
      actorId: req.user!.id,
      type: 'THREAD_REOPENED',
      boardId: existing.boardId,
      commentId: existing.id,
      objectId: existing.objectId,
      message: `${req.user!.name} reopened your comment thread on "${board.title}"`,
      dedupKey: `reopened:${existing.id}:${Date.now()}`,
    });

    res.status(200).json({
      success: true,
      data: { comment: formatted },
    });
  })
);
