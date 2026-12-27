import crypto from 'crypto';
import { Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../utils/errors.js';
import { signAccessToken } from '../utils/jwt.js';

const router = Router();

/**
 * POST /api/eval/session
 * Creates an isolated evaluation workspace with 4 role-assigned users and 1 board.
 */
router.post(
  '/session',
  asyncHandler(async (_req, res) => {
    const suffix = crypto.randomBytes(6).toString('hex');
    const passwordHash = await bcrypt.hash('EvalPass123!', 10);

    const result = await prisma.$transaction(async (tx) => {
      const owner = await tx.user.create({
        data: {
          name: 'Eval Owner',
          email: `eval-owner-${suffix}@mirro.local`,
          passwordHash,
        },
      });
      const editor = await tx.user.create({
        data: {
          name: 'Eval Editor',
          email: `eval-editor-${suffix}@mirro.local`,
          passwordHash,
        },
      });
      const commenter = await tx.user.create({
        data: {
          name: 'Eval Commenter',
          email: `eval-commenter-${suffix}@mirro.local`,
          passwordHash,
        },
      });
      const viewer = await tx.user.create({
        data: {
          name: 'Eval Viewer',
          email: `eval-viewer-${suffix}@mirro.local`,
          passwordHash,
        },
      });

      const workspace = await tx.workspace.create({
        data: {
          name: `Eval Workspace ${suffix}`,
          ownerId: owner.id,
        },
      });

      await tx.workspaceMember.createMany({
        data: [
          { workspaceId: workspace.id, userId: owner.id, role: Role.OWNER },
          { workspaceId: workspace.id, userId: editor.id, role: Role.EDITOR },
          { workspaceId: workspace.id, userId: commenter.id, role: Role.COMMENTER },
          { workspaceId: workspace.id, userId: viewer.id, role: Role.VIEWER },
        ],
      });

      const board = await tx.board.create({
        data: {
          workspaceId: workspace.id,
          title: `Eval Board ${suffix}`,
          createdById: owner.id,
        },
      });

      return { board, owner, editor, commenter, viewer };
    });

    res.status(201).json({
      board_id: result.board.id,
      owner_token: signAccessToken(result.owner.id, result.owner.email),
      editor_token: signAccessToken(result.editor.id, result.editor.email),
      commenter_token: signAccessToken(result.commenter.id, result.commenter.email),
      viewer_token: signAccessToken(result.viewer.id, result.viewer.email),
    });
  })
);

export default router;
