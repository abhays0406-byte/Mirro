import { Role } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/errors.js';

export const ROLE_PERMISSIONS: Record<
  Role,
  {
    canViewWorkspace: boolean;
    canEditBoards: boolean;
    canComment: boolean;
    canManageWorkspace: boolean;
    canManageMembers: boolean;
    canInviteMembers: boolean;
    canDeleteWorkspace: boolean;
  }
> = {
  OWNER: {
    canViewWorkspace: true,
    canEditBoards: true,
    canComment: true,
    canManageWorkspace: true,
    canManageMembers: true,
    canInviteMembers: true,
    canDeleteWorkspace: true,
  },
  EDITOR: {
    canViewWorkspace: true,
    canEditBoards: true,
    canComment: true,
    canManageWorkspace: false,
    canManageMembers: false,
    canInviteMembers: false,
    canDeleteWorkspace: false,
  },
  COMMENTER: {
    canViewWorkspace: true,
    canEditBoards: false,
    canComment: true,
    canManageWorkspace: false,
    canManageMembers: false,
    canInviteMembers: false,
    canDeleteWorkspace: false,
  },
  VIEWER: {
    canViewWorkspace: true,
    canEditBoards: false,
    canComment: false,
    canManageWorkspace: false,
    canManageMembers: false,
    canInviteMembers: false,
    canDeleteWorkspace: false,
  },
};

export function requireWorkspaceRole(...allowedRoles: Role[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
      }

      const workspaceId = req.params.workspaceId as string;
      if (!workspaceId) {
        throw new AppError('Workspace ID is required', 400, 'MISSING_WORKSPACE_ID');
      }

      const workspace = await prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true },
      });

      if (!workspace) {
        throw new AppError('Workspace not found', 404, 'WORKSPACE_NOT_FOUND');
      }

      const membership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: req.user.id,
          },
        },
      });

      if (!membership) {
        throw new AppError('You do not have access to this workspace', 403, 'FORBIDDEN');
      }

      if (allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
        throw new AppError(
          `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}`,
          403,
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      req.workspaceRole = membership.role;
      next();
    } catch (err) {
      next(err);
    }
  };
}
