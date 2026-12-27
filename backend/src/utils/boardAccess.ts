import { BoardObject, Role } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from './errors.js';

export async function assertBoardAccess(
  boardId: string,
  userId: string,
  allowedRoles?: Role[]
) {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    include: {
      workspace: { select: { id: true, name: true } },
      createdBy: true,
    },
  });

  if (!board) {
    throw new AppError('Board not found', 404, 'BOARD_NOT_FOUND');
  }

  const membership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: board.workspaceId,
        userId,
      },
    },
  });

  if (!membership) {
    throw new AppError('You do not have access to this board', 403, 'FORBIDDEN');
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
    throw new AppError(
      `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}`,
      403,
      'INSUFFICIENT_PERMISSIONS'
    );
  }

  return { board, role: membership.role };
}

export function formatBoardObject(obj: BoardObject) {
  let parsedStyle: Record<string, unknown> = {};
  try {
    parsedStyle = JSON.parse(obj.style || '{}');
  } catch {
    parsedStyle = {};
  }

  return {
    id: obj.id,
    boardId: obj.boardId,
    type: obj.type,
    x: obj.x,
    y: obj.y,
    w: obj.w,
    h: obj.h,
    text: obj.text ?? '',
    zIndex: obj.zIndex,
    style: parsedStyle,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}
