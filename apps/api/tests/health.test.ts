import request from 'supertest';
import { createApp } from '../src/app';
import * as dbModule from '../src/config/database';

describe('CHGPS API Foundation Endpoints', () => {
  const app = createApp();

  it('returns 200 OK on GET /health when MongoDB is connected', async () => {
    jest.spyOn(dbModule, 'getDatabaseHealth').mockResolvedValueOnce({
      connected: true,
      readyState: 1,
      stateLabel: 'connected',
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.service).toBe('chgps-api');
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.displayTimezone).toBe('Asia/Kolkata');
    expect(res.headers['x-request-id']).toMatch(/^req_/);
  });

  it('returns 503 on GET /health when MongoDB is disconnected', async () => {
    jest.spyOn(dbModule, 'getDatabaseHealth').mockResolvedValueOnce({
      connected: false,
      readyState: 0,
      stateLabel: 'disconnected',
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.status).toBe('degraded');
  });

  it('returns 200 OK on GET /api/v1 and OpenAPI 3.1 JSON on /api/docs.json', async () => {
    const v1Res = await request(app).get('/api/v1');
    expect(v1Res.status).toBe(200);
    expect(v1Res.body.data.name).toBe('CHGPS API');

    const docsRes = await request(app).get('/api/docs.json');
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.openapi).toBe('3.1.0');
    expect(docsRes.body.info.version).toBe('0.3.0');
    const paths = docsRes.body.paths as Record<string, Record<string, unknown>>;
    expect(paths['/api/v1/admin/hostels']?.post).toBeDefined();
    expect(paths['/api/v1/admin/allocations/reassign']?.post).toBeDefined();
    expect(paths['/api/v1/gate-passes']?.post).toBeDefined();
    expect(paths['/api/v1/gate-passes/verify-scan']?.post).toBeDefined();
    expect(paths['/api/v1/gate-passes/{id}/manual-verify']?.post).toBeDefined();
    expect(paths['/api/v1/me/devices']?.post).toBeDefined();
    expect(paths['/api/v1/me/notifications']?.get).toBeDefined();
  });

  it('returns standardized 404 error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.meta.requestId).toBeDefined();
  });
});
