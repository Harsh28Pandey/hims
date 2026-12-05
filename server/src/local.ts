import { env } from './config/env';
import { app } from './app';
import { prisma } from './lib/prisma';

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`HIMS API listening on port ${env.PORT}`);
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
