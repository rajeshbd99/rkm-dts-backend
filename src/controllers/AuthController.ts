import bcrypt from 'bcryptjs';
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { UnauthorizedError } from '../errors/AppError';
import { issueStepUpToken } from '../middleware/security';
import { UserModel } from '../models/User.model';
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  REFRESH_COOKIE_NAME,
} from '../middleware/csrf';
import { AuthService } from '../services/AuthService';
import { sendSuccess } from '../utils/apiResponse';
import { loginSchema, refreshSchema } from '../validators/auth.validator';

function setWebSessionCookies(res: Response, refreshToken: string): string {
  const isProd = env.NODE_ENV === 'production';
  const csrfToken = generateCsrfToken();

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  return csrfToken;
}

function clearWebSessionCookies(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
}

export class AuthController {
  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = loginSchema.parse(req.body);
      const result = await AuthService.login(parsed.email, parsed.password, {
        userAgent: req.header('user-agent'),
        ipAddress: req.ip,
        correlationId: res.locals.correlationId as string | undefined,
      });

      if (parsed.useCookieSession) {
        const csrfToken = setWebSessionCookies(res, result.refreshToken);
        sendSuccess(
          res,
          {
            accessToken: result.accessToken,
            csrfToken,
            user: result.user,
            memberships: result.memberships,
          },
          'Login successful'
        );
        return;
      }

      sendSuccess(res, result, 'Login successful');
    } catch (err) {
      next(err);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = refreshSchema.parse(req.body ?? {});
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      const rawToken = cookieToken || parsed.refreshToken;

      if (!rawToken) {
        throw new UnauthorizedError('Refresh token is required', 'MISSING_REFRESH_TOKEN');
      }

      const result = await AuthService.refresh(rawToken, {
        userAgent: req.header('user-agent'),
        ipAddress: req.ip,
        correlationId: res.locals.correlationId as string | undefined,
      });

      if (cookieToken) {
        const csrfToken = setWebSessionCookies(res, result.refreshToken);
        sendSuccess(
          res,
          {
            accessToken: result.accessToken,
            csrfToken,
            user: result.user,
            memberships: result.memberships,
          },
          'Token refreshed'
        );
        return;
      }

      sendSuccess(res, result, 'Token refreshed');
    } catch (err) {
      next(err);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = refreshSchema.parse(req.body ?? {});
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      const rawToken = cookieToken || parsed.refreshToken;

      await AuthService.logout(rawToken, req.authUser?.id, {
        correlationId: res.locals.correlationId as string | undefined,
      });

      if (cookieToken) {
        clearWebSessionCookies(res);
      }

      sendSuccess(res, { loggedOut: true }, 'Logout successful');
    } catch (err) {
      next(err);
    }
  }

  static async me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.authUser) {
        throw new UnauthorizedError();
      }
      const result = await AuthService.getMe(req.authUser.id);
      sendSuccess(res, result, 'Current user retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async reauth(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.authUser) {
        throw new UnauthorizedError();
      }
      const { password } = z
        .object({ password: z.string().min(1) })
        .parse(req.body);
      const user = await UserModel.findById(req.authUser.id)
        .select('+passwordHash')
        .exec();
      if (!user) {
        throw new UnauthorizedError();
      }
      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedError('Invalid password for re-authentication');
      }
      const reauthToken = issueStepUpToken(req.authUser.id);
      sendSuccess(
        res,
        { reauthToken, expiresInSeconds: 300 },
        'Step-up re-authentication successful'
      );
    } catch (err) {
      next(err);
    }
  }
}
