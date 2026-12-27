import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';

const router = Router();

// List pending invitations for the authenticated user's email
router.get(
  '/my',
  authenticate,
  asyncHandler(async (req, res) => {
    const invitations = await prisma.workspaceInvitation.findMany({
      where: {
        email: req.user!.email.toLowerCase(),
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
      include: {
        workspace: { select: { id: true, name: true, description: true } },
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
          status: inv.status,
          expiresAt: inv.expiresAt,
          createdAt: inv.createdAt,
          workspace: inv.workspace,
          invitedBy: toSafeUser(inv.invitedBy),
        })),
      },
    });
  })
);

// Public preview of an invitation by token
router.get(
  '/:token',
  asyncHandler(async (req, res) => {
    const token = req.params.token as string;

    const invitation = await prisma.workspaceInvitation.findUnique({
      where: { token },
      include: {
        workspace: { select: { id: true, name: true, description: true } },
        invitedBy: true,
      },
    });

    if (!invitation) {
      throw new AppError('Invitation not found or invalid', 404, 'INVITATION_NOT_FOUND');
    }

    const isExpired = invitation.expiresAt < new Date();
    const effectiveStatus =
      invitation.status === 'PENDING' && isExpired ? 'EXPIRED' : invitation.status;

    res.status(200).json({
      success: true,
      data: {
        invitation: {
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          status: effectiveStatus,
          expiresAt: invitation.expiresAt,
          workspace: invitation.workspace,
          invitedBy: {
            id: invitation.invitedBy.id,
            name: invitation.invitedBy.name,
            avatar: invitation.invitedBy.avatar,
          },
        },
      },
    });
  })
);

// Accept an invitation (authenticated)
router.post(
  '/:token/accept',
  authenticate,
  asyncHandler(async (req, res) => {
    const token = req.params.token as string;

    const invitation = await prisma.workspaceInvitation.findUnique({
      where: { token },
      include: {
        workspace: true,
      },
    });

    if (!invitation) {
      throw new AppError('Invalid invitation token', 404, 'INVITATION_NOT_FOUND');
    }

    if (invitation.status === 'REVOKED') {
      throw new AppError('This invitation has been revoked', 400, 'INVITATION_REVOKED');
    }

    if (invitation.status === 'ACCEPTED') {
      throw new AppError('This invitation has already been accepted', 400, 'INVITATION_ALREADY_USED');
    }

    if (invitation.status === 'EXPIRED' || invitation.expiresAt < new Date()) {
      if (invitation.status === 'PENDING') {
        await prisma.workspaceInvitation.update({
          where: { id: invitation.id },
          data: { status: 'EXPIRED' },
        });
      }
      throw new AppError('This invitation has expired', 410, 'INVITATION_EXPIRED');
    }

    if (invitation.email.toLowerCase() !== req.user!.email.toLowerCase()) {
      throw new AppError(
        `This invitation was sent to ${invitation.email}. Please sign in with that email address.`,
        403,
        'INVITATION_EMAIL_MISMATCH'
      );
    }

    const existingMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: invitation.workspaceId,
          userId: req.user!.id,
        },
      },
    });

    if (existingMembership) {
      throw new AppError(
        'You are already a member of this workspace',
        409,
        'ALREADY_MEMBER'
      );
    }

    const membership = await prisma.$transaction(async (tx) => {
      const created = await tx.workspaceMember.create({
        data: {
          workspaceId: invitation.workspaceId,
          userId: req.user!.id,
          role: invitation.role,
        },
      });

      await tx.workspaceInvitation.update({
        where: { id: invitation.id },
        data: {
          status: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      });

      return created;
    });

    res.status(200).json({
      success: true,
      data: {
        membership,
        workspace: invitation.workspace,
      },
    });
  })
);

export default router;
