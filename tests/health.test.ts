import request from 'supertest';

// Set required test env before importing createApp
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/rkm_dts_test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

import { createApp } from '../src/app';
import * as database from '../src/config/database';

describe('Health and Readiness endpoints', () => {
  const app = createApp();

  it('GET /health returns 200 with correlation ID', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.headers['x-correlation-id']).toBeDefined();
  });

  it('GET /ready returns 503 when database is disconnected', async () => {
    jest.spyOn(database, 'getDatabaseStatus').mockResolvedValueOnce({
      connected: false,
      readyState: 0,
      replicaSetSupported: false,
      replicaSetName: null,
    });

    const res = await request(app).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('GET /ready returns 200 when database is connected with replica set', async () => {
    jest.spyOn(database, 'getDatabaseStatus').mockResolvedValueOnce({
      connected: true,
      readyState: 1,
      replicaSetSupported: true,
      replicaSetName: 'atlas-rs0',
    });

    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database.replicaSetSupported).toBe(true);
    expect(res.body.data.database.replicaSetName).toBe('atlas-rs0');
  });

  it('GET /api/v1 returns API v1 info', async () => {
    const res = await request(app).get('/api/v1');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.version).toBe('v1');
  });

  it('GET /unknown returns 404 structured error', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });

  it('CORS allows configured origin and rejects arbitrary origin', async () => {
    const allowedRes = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:3000');
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const blockedRes = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example.com');
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });
});
