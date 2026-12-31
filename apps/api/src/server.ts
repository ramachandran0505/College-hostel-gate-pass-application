import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { attachSocketServer, closeSocketServer } from './realtime/socketServer';
import { startGatePassScheduler, stopGatePassScheduler } from './services/scheduler.service';

async function bootstrap(): Promise<void> {
  await connectDatabase(env.MONGODB_URI);
  const app = createApp();

  const server = app.listen(env.PORT, () => {
    console.log(`[chgps-api] listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });
  attachSocketServer(server);
  startGatePassScheduler(env.SCHEDULER_INTERVAL_MS);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[chgps-api] received ${signal}, shutting down...`);
    stopGatePassScheduler();
    await closeSocketServer();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error: unknown) => {
  console.error('[chgps-api] failed to start:', error);
  process.exit(1);
});
