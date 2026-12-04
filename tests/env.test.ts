process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/rkm_dts_test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

import { loadEnv } from '../src/config/env';

describe('Environment validation (Zod)', () => {
  const validEnv = {
    NODE_ENV: 'development',
    PORT: '5000',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/rkm_dts',
    JWT_ACCESS_SECRET: 'a_very_secure_access_secret_at_least_32_chars',
    JWT_REFRESH_SECRET: 'a_very_secure_refresh_secret_at_least_32_chars',
    FRONTEND_ORIGIN: 'http://localhost:3000',
    STORAGE_PROVIDER: 'local',
  };

  it('parses valid development environment variables', () => {
    const cfg = loadEnv(validEnv);
    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.PORT).toBe(5000);
    expect(cfg.STORAGE_PROVIDER).toBe('local');
  });

  it('rejects short JWT secrets', () => {
    expect(() =>
      loadEnv({
        ...validEnv,
        JWT_ACCESS_SECRET: 'short',
      })
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('forbids local storage in production', () => {
    expect(() =>
      loadEnv({
        ...validEnv,
        NODE_ENV: 'production',
        STORAGE_PROVIDER: 'local',
      })
    ).toThrow(/STORAGE_PROVIDER=local is forbidden in production/);
  });
});
