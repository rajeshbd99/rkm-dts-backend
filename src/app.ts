import compression from 'compression';
import cors from 'cors';
import express, { Express, Router } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { swaggerSpec } from './config/swagger';
import { correlationIdMiddleware } from './middleware/correlationId';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { healthRouter } from './routes/health.routes';
import { sendSuccess } from './utils/apiResponse';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(correlationIdMiddleware);

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => (res.locals.correlationId as string) || '',
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Liveness & readiness probes at root
  app.use('/', healthRouter);

  // OpenAPI documentation
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  // Versioned API v1 router
  const apiV1 = Router();
  apiV1.get('/', (_req, res) => {
    sendSuccess(res, { version: 'v1', service: 'rkm-dts-backend' }, 'RKM DTS API v1');
  });
  apiV1.use('/', healthRouter);

  app.use('/api/v1', apiV1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
