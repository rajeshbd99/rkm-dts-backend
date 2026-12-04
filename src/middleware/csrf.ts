import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../errors/AppError';

export const REFRESH_COOKIE_NAME = 'rkm_refresh_token';
export const CSRF_COOKIE_NAME = 'rkm_csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

/**
 * Verifies double-submit CSRF token when refresh token is sent via HttpOnly cookie (Flutter Web).
 * Native mobile clients that send refreshToken in JSON body without cookies are unaffected.
 */
export function verifyCsrfForCookieRefresh(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const cookieRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!cookieRefresh) {
    next();
    return;
  }

  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
  const csrfHeader = req.header(CSRF_HEADER_NAME);

  if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
    next(new ForbiddenError('Invalid CSRF token', 'CSRF_MISMATCH'));
    return;
  }

  next();
}
