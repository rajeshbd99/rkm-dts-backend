import pino from 'pino';
import { env } from './env';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.refreshToken',
      '*.accessToken',
      '*.MONGODB_URI',
      '*.JWT_ACCESS_SECRET',
      '*.JWT_REFRESH_SECRET',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'rkm-dts-backend',
    env: env.NODE_ENV,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
