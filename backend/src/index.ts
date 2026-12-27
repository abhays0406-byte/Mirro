import http from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { boardRoomManager } from './realtime/boardRoomManager.js';

const app = createApp();
const server = http.createServer(app);
boardRoomManager.attach(server);

server.listen(env.port, () => {
  console.log(`MIRRO API & WebSocket server running on http://localhost:${env.port} (${env.nodeEnv})`);
});

async function handleShutdown(signal: string) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  await boardRoomManager.shutdown();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => void handleShutdown('SIGINT'));
process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
