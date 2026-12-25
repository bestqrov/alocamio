import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { buildApp, signUp } from './helpers';

describe('Phase 8 — hardening (integration)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await buildApp({ UPLOAD_RATE_LIMIT_PER_MINUTE: '2' });
  });
  afterAll(() => app.close());

  it('rate-limits uploads separately from ordinary requests', async () => {
    const { c } = await signUp(app);
    const audio = { data: Buffer.from('not audio'), name: 'a.webm' };
    for (let i = 0; i < 2; i++) await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST' }, audio).expect(400);
    await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST' }, audio).expect(429);
    // Non-multipart traffic is not counted against the upload limit.
    await c.get('/api/v1/auth/me').expect(200);
    await c.post('/api/v1/voice/notes/text', { purpose: 'REQUEST', transcript: 'de Rabat à Tanger demain, 300 kg' }).expect(201);
  });

  it('sends security headers and hides internals on errors', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/definitely-not-a-route').expect(404);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|node_modules|\.ts:\d+/);
  });
});
