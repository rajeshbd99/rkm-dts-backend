import { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from '../errors/AppError';

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('$') || k.includes('.')) {
        continue;
      }
      clean[k] = sanitizeValue(v);
    }
    return clean;
  }
  return value;
}

export function sanitizeNoSqlInput(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    const cleaned = sanitizeValue(req.query) as Record<string, unknown>;
    for (const key of Object.keys(req.query)) {
      if (!(key in cleaned)) {
        delete req.query[key];
      } else {
        (req.query as Record<string, unknown>)[key] = cleaned[key];
      }
    }
  }
  next();
}

export const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    message: 'Too many requests. Please try again later.',
    code: 'RATE_LIMITED',
  },
});

export interface StepUpPayload {
  uid: string;
  purpose: 'REAUTH';
}

export function issueStepUpToken(uid: string): string {
  return jwt.sign({ uid, purpose: 'REAUTH' }, env.JWT_ACCESS_SECRET, {
    expiresIn: '5m',
  });
}

export function requireStepUpAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.authUser) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }

  const rawToken = req.header('x-reauth-token');
  if (!rawToken) {
    next(
      new UnauthorizedError(
        'Step-up re-authentication required for this sensitive action',
        'STEP_UP_REQUIRED'
      )
    );
    return;
  }

  try {
    const decoded = jwt.verify(
      rawToken,
      env.JWT_ACCESS_SECRET
    ) as StepUpPayload;
    if (decoded.purpose !== 'REAUTH' || decoded.uid !== req.authUser.id) {
      next(
        new UnauthorizedError(
          'Invalid step-up re-authentication token',
          'STEP_UP_INVALID'
        )
      );
      return;
    }
    next();
  } catch {
    next(
      new UnauthorizedError(
        'Expired or invalid step-up re-authentication token',
        'STEP_UP_EXPIRED'
      )
    );
  }
}
