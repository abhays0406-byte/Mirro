import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: false,
    testTimeout: 20000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'file:./test.db',
      JWT_ACCESS_SECRET: 'test-access-secret-key-for-vitest-123456',
      JWT_REFRESH_SECRET: 'test-refresh-secret-key-for-vitest-123456',
      AI_API_KEY: '',
      GEMINI_API_KEY: '',
      OPENAI_API_KEY: '',
    },
  },
});
