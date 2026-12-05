import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { attachRealtime } from './lib/realtime';

const app = createApp();
const server = http.createServer(app);

export const io = new SocketIOServer(server, {
  cors: {
    origin: env.corsOrigins,
    credentials: true
  }
});

attachRealtime(io);

async function start() {
  await prisma.$connect();
  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(`HIMS API listening on port ${env.PORT}`);
  });
}

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

start().catch(async (error) => {
  console.error('Failed to start HIMS API:', error);
  await prisma.$disconnect();
  process.exit(1);
});
