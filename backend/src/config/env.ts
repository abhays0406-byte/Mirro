import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const DEV_ACCESS_SECRET = 'mirro-dev-access-secret-key-9f8d7c6b5a4e3d2c1b0a';
const DEV_REFRESH_SECRET = 'mirro-dev-refresh-secret-key-1a2b3c4d5e6f7a8b9c0d';

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtAccessSecret = process.env.JWT_ACCESS_SECRET || DEV_ACCESS_SECRET;
const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET || DEV_REFRESH_SECRET;

if (
  nodeEnv === 'production' &&
  (jwtAccessSecret === DEV_ACCESS_SECRET ||
    jwtRefreshSecret === DEV_REFRESH_SECRET ||
    jwtAccessSecret.length < 32 ||
    jwtRefreshSecret.length < 32)
) {
  throw new Error(
    'FATAL: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set to strong random values (>= 32 chars) in production.'
  );
}

const rawCors = process.env.CORS_ORIGIN || 'http://localhost:5173';
const corsOrigins = rawCors.includes(',')
  ? rawCors.split(',').map((s) => s.trim()).filter(Boolean)
  : rawCors;

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv,
  databaseUrl: process.env.DATABASE_URL || 'file:./dev.db',
  jwtAccessSecret,
  jwtRefreshSecret,
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  corsOrigin: rawCors,
  corsOrigins,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  authRateLimitWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX || 50),
  wsMaxConnectionsPerBoard: Number(process.env.WS_MAX_CONNECTIONS_PER_BOARD || 50),
  wsMaxTotalConnections: Number(process.env.WS_MAX_TOTAL_CONNECTIONS || 500),
  snapshotIntervalMs: Number(process.env.SNAPSHOT_INTERVAL_MS || 300000),
  snapshotUpdateThreshold: Number(process.env.SNAPSHOT_UPDATE_THRESHOLD || 25),
  compactionRetentionUpdates: Number(process.env.COMPACTION_RETENTION_UPDATES || 10),
  compactionIntervalMs: Number(process.env.COMPACTION_INTERVAL_MS || 600000),
  aiProvider: (process.env.AI_PROVIDER || 'gemini').toLowerCase(),
  aiApiKey: process.env.AI_API_KEY || process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'gemini-3.5-flash-lite',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 30000),
  aiMaxConcurrentJobs: Number(process.env.AI_MAX_CONCURRENT_JOBS || 3),
};
