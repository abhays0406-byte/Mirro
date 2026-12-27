import crypto from 'crypto';
import { Role } from '@prisma/client';
import { Router } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { ROLE_PERMISSIONS, requireWorkspaceRole } from '../middleware/rbac.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';
import {
  createInvitationSchema,
  createWorkspaceSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  updateWorkspaceSchema,
} from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

// Create workspace
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = createWorkspaceSchema.parse(req.body);
    const userId = req.user!.id;

    const workspace = await prisma.$transaction(async (tx) => {
      const created = await tx.workspace.create({
        data: {
          name: data.name,
          description: data.description || null,
          ownerId: userId,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: created.id,
          userId,
          role: Role.OWNER,
        },
      });

      return created;
    });

    res.status(201).json({
      success: true,
      data: {
        workspace: {
          ...workspace,
          myRole: Role.OWNER,
          permissions: ROLE_PERMISSIONS.OWNER,
          memberCount: 1,
        },
      },
    });
  })
);

// List workspaces accessible to current user
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;

    const memberships = await prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: {
          include: {
            owner: true,
            _count: {
              select: { members: true },
            },
          },
        },
      },
      orderBy: {
        workspace: { updatedAt: 'desc' },
      },
    });

    const workspaces = memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      description: m.workspace.description,
      ownerId: m.workspace.ownerId,
      owner: toSafeUser(m.workspace.owner),
      createdAt: m.workspace.createdAt,
      updatedAt: m.workspace.updatedAt,
      myRole: m.role,
      permissions: ROLE_PERMISSIONS[m.role],
      memberCount: m.workspace._count.members,
    }));

    res.status(200).json({
      success: true,
      data: { workspaces },
    });
  })
);

// View workspace details
router.get(
  '/:workspaceId',
  requireWorkspaceRole(),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        owner: true,
        members: {
          include: { user: true },
          orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        },
      },
    });

    if (!workspace) {
      throw new AppError('Workspace not found', 404, 'WORKSPACE_NOT_FOUND');
    }

    const myRole = req.workspaceRole!;

    res.status(200).json({
      success: true,
      data: {
        workspace: {
          id: workspace.id,
          name: workspace.name,
          description: workspace.description,
          ownerId: workspace.ownerId,
          owner: toSafeUser(workspace.owner),
          createdAt: workspace.createdAt,
          updatedAt: workspace.updatedAt,
          myRole,
          permissions: ROLE_PERMISSIONS[myRole],
          memberCount: workspace.members.length,
          members: workspace.members.map((m) => ({
            id: m.id,
            workspaceId: m.workspaceId,
            userId: m.userId,
            role: m.role,
            joinedAt: m.joinedAt,
            user: toSafeUser(m.user),
          })),
        },
      },
    });
  })
);

// Update workspace name and description (OWNER only)
router.patch(
  '/:workspaceId',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const data = updateWorkspaceSchema.parse(req.body);

    const updated = await prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
      },
      include: {
        owner: true,
        _count: { select: { members: true } },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        workspace: {
          id: updated.id,
          name: updated.name,
          description: updated.description,
          ownerId: updated.ownerId,
          owner: toSafeUser(updated.owner),
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
          myRole: req.workspaceRole!,
          permissions: ROLE_PERMISSIONS[req.workspaceRole!],
          memberCount: updated._count.members,
        },
      },
    });
  })
);

// Delete workspace (OWNER only)
router.delete(
  '/:workspaceId',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;

    await prisma.workspace.delete({
      where: { id: workspaceId },
    });

    res.status(200).json({
      success: true,
      data: { message: 'Workspace deleted successfully' },
    });
  })
);

// Transfer workspace ownership (OWNER only)
router.post(
  '/:workspaceId/transfer-ownership',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const { newOwnerId } = transferOwnershipSchema.parse(req.body);

    if (newOwnerId === req.user!.id) {
      throw new AppError('You are already the owner of this workspace', 400, 'ALREADY_OWNER');
    }

    const targetMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: newOwnerId,
        },
      },
    });

    if (!targetMembership) {
      throw new AppError(
        'Target user must be an existing member of this workspace',
        404,
        'MEMBER_NOT_FOUND'
      );
    }

    await prisma.$transaction([
      prisma.workspace.update({
        where: { id: workspaceId },
        data: { ownerId: newOwnerId },
      }),
      prisma.workspaceMember.update({
        where: { id: targetMembership.id },
        data: { role: Role.OWNER },
      }),
      prisma.workspaceMember.update({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: req.user!.id,
          },
        },
        data: { role: Role.EDITOR },
      }),
    ]);

    res.status(200).json({
      success: true,
      data: { message: 'Workspace ownership transferred successfully' },
    });
  })
);

// Search workspace members for @mentions
router.get(
  '/:workspaceId/members/search',
  requireWorkspaceRole(),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: { user: true },
      orderBy: { joinedAt: 'asc' },
    });

    const filtered = members
      .filter(
        (m) =>
          !q ||
          m.user.name.toLowerCase().includes(q) ||
          m.user.email.toLowerCase().includes(q)
      )
      .slice(0, 15)
      .map((m) => ({
        id: m.user.id,
        name: m.user.name,
        email: m.user.email,
        avatar: m.user.avatar,
        role: m.role,
      }));

    res.status(200).json({
      success: true,
      data: { members: filtered },
    });
  })
);

// List workspace members
router.get(
  '/:workspaceId/members',
  requireWorkspaceRole(),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;

    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: { user: true },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });

    res.status(200).json({
      success: true,
      data: {
        members: members.map((m) => ({
          id: m.id,
          workspaceId: m.workspaceId,
          userId: m.userId,
          role: m.role,
          joinedAt: m.joinedAt,
          user: toSafeUser(m.user),
        })),
      },
    });
  })
);

// Update member role (OWNER only)
router.patch(
  '/:workspaceId/members/:memberId',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const memberId = req.params.memberId as string;
    const { role } = updateMemberRoleSchema.parse(req.body);

    const targetMember = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      include: { user: true },
    });

    if (!targetMember) {
      throw new AppError('Member not found in this workspace', 404, 'MEMBER_NOT_FOUND');
    }

    if (targetMember.role === Role.OWNER && role !== Role.OWNER) {
      const ownerCount = await prisma.workspaceMember.count({
        where: { workspaceId, role: Role.OWNER },
      });
      if (ownerCount <= 1) {
        throw new AppError(
          'Cannot demote the last workspace owner. Transfer ownership first.',
          400,
          'LAST_OWNER_REQUIRED'
        );
      }
    }

    const updated = await prisma.workspaceMember.update({
      where: { id: targetMember.id },
      data: { role },
      include: { user: true },
    });

    res.status(200).json({
      success: true,
      data: {
        member: {
          id: updated.id,
          workspaceId: updated.workspaceId,
          userId: updated.userId,
          role: updated.role,
          joinedAt: updated.joinedAt,
          user: toSafeUser(updated.user),
        },
      },
    });
  })
);

// Remove member (OWNER only, or self-leave if not sole owner)
router.delete(
  '/:workspaceId/members/:memberId',
  requireWorkspaceRole(),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const memberId = req.params.memberId as string;

    const targetMember = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
    });

    if (!targetMember) {
      throw new AppError('Member not found in this workspace', 404, 'MEMBER_NOT_FOUND');
    }

    const isSelf = targetMember.userId === req.user!.id;
    if (!isSelf && req.workspaceRole !== Role.OWNER) {
      throw new AppError('Only workspace owners can remove other members', 403, 'FORBIDDEN');
    }

    if (targetMember.role === Role.OWNER) {
      const ownerCount = await prisma.workspaceMember.count({
        where: { workspaceId, role: Role.OWNER },
      });
      if (ownerCount <= 1) {
        throw new AppError(
          'Cannot remove the last workspace owner. Transfer ownership or delete the workspace.',
          400,
          'LAST_OWNER_REQUIRED'
        );
      }
    }

    await prisma.workspaceMember.delete({
      where: { id: targetMember.id },
    });

    res.status(200).json({
      success: true,
      data: { message: 'Member removed from workspace' },
    });
  })
);

// Create workspace invitation (OWNER only)
router.post(
  '/:workspaceId/invitations',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const data = createInvitationSchema.parse(req.body);

    // Check if user is already a member
    const existingUser = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (existingUser) {
      const existingMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: existingUser.id,
          },
        },
      });
      if (existingMember) {
        throw new AppError(
          'User with this email is already a member of this workspace',
          409,
          'ALREADY_MEMBER'
        );
      }
    }

    // Revoke any previous pending invitations for the same email in this workspace
    await prisma.workspaceInvitation.updateMany({
      where: {
        workspaceId,
        email: data.email,
        status: 'PENDING',
      },
      data: { status: 'REVOKED' },
    });

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const invitation = await prisma.workspaceInvitation.create({
      data: {
        workspaceId,
        email: data.email,
        role: data.role as Role,
        token,
        invitedById: req.user!.id,
        expiresAt,
      },
      include: {
        workspace: { select: { id: true, name: true } },
        invitedBy: true,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        invitation: {
          id: invitation.id,
          workspaceId: invitation.workspaceId,
          email: invitation.email,
          role: invitation.role,
          token: invitation.token,
          status: invitation.status,
          expiresAt: invitation.expiresAt,
          createdAt: invitation.createdAt,
          workspace: invitation.workspace,
          invitedBy: toSafeUser(invitation.invitedBy),
          inviteUrl: `${env.frontendUrl}/invitations/${invitation.token}`,
        },
      },
    });
  })
);

// List workspace invitations (OWNER only)
router.get(
  '/:workspaceId/invitations',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;

    const invitations = await prisma.workspaceInvitation.findMany({
      where: { workspaceId },
      include: {
        invitedBy: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({
      success: true,
      data: {
        invitations: invitations.map((inv) => ({
          id: inv.id,
          workspaceId: inv.workspaceId,
          email: inv.email,
          role: inv.role,
          token: inv.token,
          status: inv.status === 'PENDING' && inv.expiresAt < new Date() ? 'EXPIRED' : inv.status,
          expiresAt: inv.expiresAt,
          acceptedAt: inv.acceptedAt,
          createdAt: inv.createdAt,
          invitedBy: toSafeUser(inv.invitedBy),
          inviteUrl: `${env.frontendUrl}/invitations/${inv.token}`,
        })),
      },
    });
  })
);

// Revoke workspace invitation (OWNER only)
router.delete(
  '/:workspaceId/invitations/:invitationId',
  requireWorkspaceRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const workspaceId = req.params.workspaceId as string;
    const invitationId = req.params.invitationId as string;

    const invitation = await prisma.workspaceInvitation.findFirst({
      where: { id: invitationId, workspaceId },
    });

    if (!invitation) {
      throw new AppError('Invitation not found', 404, 'INVITATION_NOT_FOUND');
    }

    if (invitation.status !== 'PENDING') {
      throw new AppError('Only pending invitations can be revoked', 400, 'INVALID_INVITATION_STATUS');
    }

    await prisma.workspaceInvitation.update({
      where: { id: invitation.id },
      data: { status: 'REVOKED' },
    });

    res.status(200).json({
      success: true,
      data: { message: 'Invitation revoked successfully' },
    });
  })
);

export default router;
