import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.routes.js';
import { aiJobsRouter, boardAiRouter } from './routes/ai.routes.js';
import { boardsRouter, workspaceBoardsRouter } from './routes/board.routes.js';
import boardObjectRoutes from './routes/boardObject.routes.js';
import { boardCommentsRouter, commentsRouter } from './routes/comment.routes.js';
import evalRoutes from './routes/eval.routes.js';
import invitationRoutes from './routes/invitation.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import userRoutes from './routes/user.routes.js';
import versionRoutes from './routes/version.routes.js';
import workspaceRoutes from './routes/workspace.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({
        success: true,
        data: {
          status: 'ok',
          service: 'mirro-api',
          database: 'connected',
          uptime: Math.round(process.uptime()),
        },
      });
    } catch {
      res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database health check failed',
        },
      });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/workspaces', workspaceRoutes);
  app.use('/api/workspaces/:workspaceId/boards', workspaceBoardsRouter);
  app.use('/api/boards', boardsRouter);
  app.use('/api/boards/:boardId/objects', boardObjectRoutes);
  app.use('/api/boards/:boardId/versions', versionRoutes);
  app.use('/api/boards/:boardId/comments', boardCommentsRouter);
  app.use('/api/boards/:boardId/ai', boardAiRouter);
  app.use('/api/ai/jobs', aiJobsRouter);
  app.use('/api/comments', commentsRouter);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/eval', evalRoutes);
  app.use('/api/invitations', invitationRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
