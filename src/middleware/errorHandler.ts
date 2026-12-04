import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger';
import { AppError } from '../errors/AppError';

export function notFoundHandler(req: Request, res: Response): void {
  const correlationId = res.locals.correlationId as string | undefined;
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`,
    code: 'ROUTE_NOT_FOUND',
    ...(correlationId ? { correlationId } : {}),
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const correlationId = res.locals.correlationId as string | undefined;

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Request validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
      ...(correlationId ? { correlationId } : {}),
    });
    return;
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, correlationId, path: req.path }, err.message);
    } else {
      logger.warn({ code: err.code, correlationId, path: req.path }, err.message);
    }

    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
      ...(correlationId ? { correlationId } : {}),
    });
    return;
  }

  const httpErr = err as { status?: number; statusCode?: number; type?: string };
  if (httpErr?.type === 'entity.too.large' || httpErr?.status === 413) {
    res.status(413).json({
      success: false,
      message: 'Request payload exceeds the maximum allowed size',
      code: 'PAYLOAD_TOO_LARGE',
      ...(correlationId ? { correlationId } : {}),
    });
    return;
  }

  if (httpErr?.type === 'entity.parse.failed' || httpErr?.status === 400) {
    res.status(400).json({
      success: false,
      message: 'Malformed JSON request body',
      code: 'INVALID_JSON',
      ...(correlationId ? { correlationId } : {}),
    });
    return;
  }

  logger.error({ err, correlationId, path: req.path }, 'Unhandled unexpected error');

  res.status(500).json({
    success: false,
    message: 'An unexpected internal error occurred',
    code: 'INTERNAL_ERROR',
    ...(correlationId ? { correlationId } : {}),
  });
}
