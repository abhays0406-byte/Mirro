import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { toSafeUser } from '../utils/sanitize.js';
import { changePasswordSchema, updateProfileSchema } from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    res.status(200).json({
      success: true,
      data: { user: req.user },
    });
  })
);

router.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const data = updateProfileSchema.parse(req.body);

    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.avatar !== undefined ? { avatar: data.avatar === '' ? null : data.avatar } : {}),
      },
    });

    res.status(200).json({
      success: true,
      data: { user: toSafeUser(updated) },
    });
  })
);

router.post(
  '/me/password',
  asyncHandler(async (req, res) => {
    const data = changePasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
    });

    if (!user) {
      throw new AppError('User not found', 404, 'NOT_FOUND');
    }

    const isCurrentValid = await bcrypt.compare(data.currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      throw new AppError('Current password is incorrect', 400, 'INVALID_CURRENT_PASSWORD');
    }

    const isSamePassword = await bcrypt.compare(data.newPassword, user.passwordHash);
    if (isSamePassword) {
      throw new AppError(
        'New password must be different from your current password',
        400,
        'SAME_PASSWORD'
      );
    }

    const passwordHash = await bcrypt.hash(data.newPassword, 12);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    res.status(200).json({
      success: true,
      data: { message: 'Password updated successfully' },
    });
  })
);

export default router;
