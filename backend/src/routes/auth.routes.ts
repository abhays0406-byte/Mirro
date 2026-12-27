import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimiter.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import {
  clearRefreshCookie,
  hashToken,
  parseDurationMs,
  setRefreshCookie,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/jwt.js';
import { env } from '../config/env.js';
import { toSafeUser } from '../utils/sanitize.js';
import { loginSchema, registerSchema } from '../validators/schemas.js';

const router = Router();

async function issueTokens(userId: string, email: string) {
  const jti = crypto.randomUUID();
  const accessToken = signAccessToken(userId, email);
  const refreshToken = signRefreshToken(userId, jti);
  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + parseDurationMs(env.jwtRefreshExpiresIn));

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  return { accessToken, refreshToken };
}

router.post(
  '/register',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const data = registerSchema.parse(req.body);

    const existing = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);

    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash,
      },
    });

    const { accessToken, refreshToken } = await issueTokens(user.id, user.email);
    setRefreshCookie(res, refreshToken);

    if (env.nodeEnv !== 'test') {
      console.info(JSON.stringify({ level: 'info', event: 'auth_register_success', userId: user.id }));
    }

    res.status(201).json({
      success: true,
      data: {
        user: toSafeUser(user),
        accessToken,
        refreshToken,
      },
    });
  })
);

router.post(
  '/login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const data = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (!user) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const isValid = await bcrypt.compare(data.password, user.passwordHash);
    if (!isValid) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.email);
    setRefreshCookie(res, refreshToken);

    res.status(200).json({
      success: true,
      data: {
        user: toSafeUser(user),
        accessToken,
        refreshToken,
      },
    });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const incomingToken =
      (req.cookies?.mirro_refresh_token as string | undefined) ||
      (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined);

    if (!incomingToken) {
      throw new AppError('Refresh token is required', 401, 'MISSING_REFRESH_TOKEN');
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(incomingToken);
    } catch {
      clearRefreshCookie(res);
      throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    const tokenHash = hashToken(incomingToken);
    const storedToken = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!storedToken || storedToken.revokedAt || storedToken.expiresAt < new Date()) {
      clearRefreshCookie(res);
      throw new AppError('Refresh token is revoked or expired', 401, 'INVALID_REFRESH_TOKEN');
    }

    if (storedToken.userId !== decoded.sub) {
      clearRefreshCookie(res);
      throw new AppError('Refresh token mismatch', 401, 'INVALID_REFRESH_TOKEN');
    }

    // Rotate refresh token: revoke old token and issue a fresh pair
    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { revokedAt: new Date() },
    });

    const { accessToken, refreshToken } = await issueTokens(
      storedToken.user.id,
      storedToken.user.email
    );
    setRefreshCookie(res, refreshToken);

    res.status(200).json({
      success: true,
      data: {
        user: toSafeUser(storedToken.user),
        accessToken,
        refreshToken,
      },
    });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const incomingToken =
      (req.cookies?.mirro_refresh_token as string | undefined) ||
      (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined);

    if (incomingToken) {
      const tokenHash = hashToken(incomingToken);
      await prisma.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    clearRefreshCookie(res);

    res.status(200).json({
      success: true,
      data: { message: 'Logged out successfully' },
    });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        user: req.user,
      },
    });
  })
);

export default router;
