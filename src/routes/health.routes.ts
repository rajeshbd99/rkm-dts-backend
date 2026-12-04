import { Router, Request, Response } from 'express';
import { getDatabaseStatus } from '../config/database';
import { sendSuccess } from '../utils/apiResponse';

export const healthRouter = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     summary: Liveness probe
 *     description: Confirms the backend process is running.
 *     responses:
 *       200:
 *         description: Service is alive
 */
healthRouter.get('/health', (_req: Request, res: Response) => {
  sendSuccess(
    res,
    {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    'Service is healthy'
  );
});

/**
 * @openapi
 * /ready:
 *   get:
 *     summary: Readiness probe
 *     description: Checks MongoDB connectivity and replica-set transaction support.
 *     responses:
 *       200:
 *         description: Service is ready to handle traffic
 *       503:
 *         description: Service is not ready
 */
healthRouter.get('/ready', async (_req: Request, res: Response) => {
  const dbStatus = await getDatabaseStatus();
  const isReady = dbStatus.connected;

  if (!isReady) {
    res.status(503).json({
      success: false,
      message: 'Service is not ready: database disconnected',
      code: 'SERVICE_UNAVAILABLE',
      details: { database: dbStatus },
      correlationId: res.locals.correlationId,
    });
    return;
  }

  sendSuccess(
    res,
    {
      status: 'ready',
      database: dbStatus,
      timestamp: new Date().toISOString(),
    },
    'Service is ready'
  );
});
