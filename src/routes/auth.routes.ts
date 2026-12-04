import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthController } from '../controllers/AuthController';
import { authenticate } from '../middleware/auth';
import { verifyCsrfForCookieRefresh } from '../middleware/csrf';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again later.',
    code: 'RATE_LIMITED',
  },
});

authRouter.post('/login', authLimiter, AuthController.login);
authRouter.post('/refresh', authLimiter, verifyCsrfForCookieRefresh, AuthController.refresh);
authRouter.post('/logout', verifyCsrfForCookieRefresh, AuthController.logout);
authRouter.get('/me', authenticate, AuthController.me);
authRouter.post('/reauth', authLimiter, authenticate, AuthController.reauth);
