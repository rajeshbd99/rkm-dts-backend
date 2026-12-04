import compression from 'compression';
import cookieParser from 'cookie-parser';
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
import { globalApiLimiter, sanitizeNoSqlInput } from './middleware/security';
import { assignmentRouter } from './routes/assignment.routes';
import { authRouter } from './routes/auth.routes';
import { campaignRouter } from './routes/campaign.routes';
import { developerRouter } from './routes/developer.routes';
import { donationHeadRouter } from './routes/donationHead.routes';
import { donorRouter } from './routes/donor.routes';
import { financialControlRouter } from './routes/financialControl.routes';
import { healthRouter } from './routes/health.routes';
import { monthlyDueRouter } from './routes/monthlyDue.routes';
import { monthlyPaymentRouter } from './routes/monthlyPayment.routes';
import { occasionalDonationRouter } from './routes/occasionalDonation.routes';
import { organizationRouter } from './routes/organization.routes';
import {
  dashboardRouter,
  notificationRouter,
  reportRouter,
  whatsappRouter,
} from './routes/phase7.routes';
import { receiptRouter } from './routes/receipt.routes';
import { settlementRouter } from './routes/settlement.routes';
import { subscriptionRouter } from './routes/subscription.routes';
import { userRouter } from './routes/user.routes';
import { sendSuccess } from './utils/apiResponse';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(correlationIdMiddleware);

  app.use(
    pinoHttp({
      logger,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-reauth-token"]',
          'req.body.password',
          'req.body.refreshToken',
        ],
        censor: '[REDACTED]',
      },
      genReqId: (_req, res) => (res.locals.correlationId as string) || '',
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );

  const allowedOrigins = env.FRONTEND_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0 && o !== '*');

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no Origin header (mobile apps, curl, health checks)
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalizedOrigin = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalizedOrigin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(sanitizeNoSqlInput);
  app.use('/api/v1', globalApiLimiter);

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
  apiV1.use('/assignments', assignmentRouter);
  apiV1.use('/auth', authRouter);
  apiV1.use('/campaigns', campaignRouter);
  apiV1.use('/dashboards', dashboardRouter);
  apiV1.use('/developer', developerRouter);
  apiV1.use('/donation-heads', donationHeadRouter);
  apiV1.use('/donors', donorRouter);
  apiV1.use('/financial-controls', financialControlRouter);
  apiV1.use('/monthly-dues', monthlyDueRouter);
  apiV1.use('/monthly-payments', monthlyPaymentRouter);
  apiV1.use('/notifications', notificationRouter);
  apiV1.use('/occasional-donations', occasionalDonationRouter);
  apiV1.use('/organizations', organizationRouter);
  apiV1.use('/receipts', receiptRouter);
  apiV1.use('/reports', reportRouter);
  apiV1.use('/settlements', settlementRouter);
  apiV1.use('/subscriptions', subscriptionRouter);
  apiV1.use('/users', userRouter);
  apiV1.use('/whatsapp', whatsappRouter);

  app.use('/api/v1', apiV1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
