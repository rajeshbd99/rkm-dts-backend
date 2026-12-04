import http from 'http';
import { createApp } from './app';
import { checkReplicaSetSupport, connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { logger } from './config/logger';
import { DueGenerationService } from './services/DueGenerationService';
import { NotificationService } from './services/NotificationService';

async function bootstrap(): Promise<void> {
  await connectDatabase();
  const rsStatus = await checkReplicaSetSupport();
  if (!rsStatus.supported) {
    logger.warn(
      'MongoDB is NOT running as a replica set or mongos. Multi-document financial transactions require a replica set (e.g., MongoDB Atlas).'
    );
  } else {
    logger.info({ replicaSetName: rsStatus.setName }, 'MongoDB replica-set transactions verified');
  }

  const app = createApp();
  const server: http.Server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ host: '0.0.0.0', port: env.PORT }, 'RKM DTS Backend server started');
    if (rsStatus.supported) {
      DueGenerationService.runCatchUpAllActiveOrgs()
        .then((results) => {
          logger.info({ orgCount: results.length }, 'Startup monthly due catch-up completed');
          return NotificationService.runCatchUpAllActiveOrgs();
        })
        .then((notifResults) => {
          logger.info({ orgCount: notifResults.length }, 'Startup reminder catch-up completed');
        })
        .catch((err) => {
          logger.error({ err }, 'Startup catch-up failed');
        });
    }
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr }, 'Error closing HTTP server');
        process.exit(1);
      }
      try {
        await disconnectDatabase();
        logger.info('Graceful shutdown completed');
        process.exit(0);
      } catch (dbErr) {
        logger.error({ err: dbErr }, 'Error disconnecting MongoDB during shutdown');
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start RKM DTS Backend');
  process.exit(1);
});
