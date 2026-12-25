import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { AuditService } from '../src/audit/audit.service';
import { createAdmin } from '../src/users/create-admin';

const PASSWORD = 'a-long-test-password';
let seq = 0;
/** Unique Moroccan mobile number per call: 0600000001, 0600000002, … */
const nextPhone = () => `06${String(++seq).padStart(8, '0')}`;

async function buildApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_ACCESS_SECRET: 'integration-test-secret-0123456789abcdef',
    LOG_LEVEL: 'silent',
    COOKIE_SECURE: 'false',
    ENABLE_SWAGGER: 'false',
    AUTH_RATE_LIMIT_PER_MINUTE: '1000',
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false, bufferLogs: true });
  configureApp(app, env);
  await app.init();
  return app;
}

/** A browser-like client: keeps cookies and sends the CSRF header like the web app does. */
async function client(app: NestExpressApplication) {
  const agent = request.agent(app.getHttpServer());
  const { body } = await agent.get('/api/v1/auth/csrf').expect(200);
  const csrf: string = body.csrfToken;
  return {
    agent,
    get: (url: string) => agent.get(url),
    post: (url: string, data?: object) => agent.post(url).set('x-csrf-token', csrf).send(data),
    del: (url: string) => agent.delete(url).set('x-csrf-token', csrf),
  };
}

function cookieValue(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.slice(name.length + 1);
}

describe('Phase 1 — auth, RBAC, audit (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function signUp(extra: object = {}) {
    const c = await client(app);
    const phone = nextPhone();
    const res = await c.post('/api/v1/auth/register', { fullName: 'Test User', phone, password: PASSWORD, ...extra });
    return { c, res, phone };
  }

  async function signInAdmin() {
    const email = `admin${++seq}@alocamio.test`;
    await createAdmin(
      { prisma, passwords: app.get(PasswordService), audit: app.get(AuditService) },
      { fullName: 'Admin', email, password: 'admin-password-long-enough' },
    );
    const c = await client(app);
    const res = await c.post('/api/v1/auth/login', { identifier: email, password: 'admin-password-long-enough' }).expect(200);
    return { c, id: res.body.user.id as string };
  }

  describe('registration', () => {
    it('creates a customer, sets httpOnly cookies and never returns the password hash', async () => {
      const { c, res, phone } = await signUp();
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ fullName: 'Test User', roles: ['CUSTOMER'], status: 'ACTIVE', locale: 'ar' });
      expect(res.body.user.phone).toBe(`+212${phone.slice(1)}`);
      expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);

      const setCookie = (res.headers['set-cookie'] as unknown as string[]).join('\n');
      expect(setCookie).toMatch(/ac_at=[^;]+;.*HttpOnly/);
      expect(setCookie).toMatch(/ac_rt=[^;]+;.*Path=\/api\/v1\/auth;.*HttpOnly/);

      const me = await c.get('/api/v1/auth/me').expect(200);
      expect(me.body.id).toBe(res.body.user.id);
    });

    it('registers a carrier when asked', async () => {
      const { res } = await signUp({ role: 'CARRIER', locale: 'fr' });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ roles: ['CARRIER'], locale: 'fr' });
    });

    it.each([['ADMIN'], ['COMPANY'], ['SUPPORT']])('refuses to self-assign %s', async (role) => {
      const { res } = await signUp({ role });
      expect(res.status).toBe(400);
    });

    it('refuses client-supplied sensitive fields', async () => {
      const { res } = await signUp({ status: 'ACTIVE', id: '00000000-0000-0000-0000-000000000000' });
      expect(res.status).toBe(400);
    });

    it('rejects a duplicate phone in any format', async () => {
      const { phone } = await signUp();
      const c = await client(app);
      const dup = await c.post('/api/v1/auth/register', { fullName: 'Other', phone: `+212 ${phone.slice(1)}`, password: PASSWORD });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toBe('account_exists');
    });

    it('rejects a POST without the CSRF header', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ fullName: 'No Csrf', phone: nextPhone(), password: PASSWORD });
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('csrf_invalid');
    });

    it('enforces "phone or email" in the database itself', async () => {
      await expect(prisma.user.create({ data: { fullName: 'Ghost', passwordHash: 'x' } })).rejects.toThrow();
    });
  });

  describe('login', () => {
    it('accepts the phone in another format and records the success', async () => {
      const { phone, res: reg } = await signUp();
      const c = await client(app);
      const res = await c.post('/api/v1/auth/login', { identifier: `00212${phone.slice(1)}`, password: PASSWORD });
      expect(res.status).toBe(200);
      const log = await prisma.auditLog.findFirst({ where: { action: 'auth.login.success', actorId: reg.body.user.id } });
      expect(log).not.toBeNull();
      expect(JSON.stringify(log)).not.toContain(PASSWORD);
    });

    it('gives the same answer for a wrong password and an unknown account', async () => {
      const { phone } = await signUp();
      const c = await client(app);
      const wrong = await c.post('/api/v1/auth/login', { identifier: phone, password: 'wrong-password' });
      const unknown = await c.post('/api/v1/auth/login', { identifier: '0799999999', password: 'wrong-password' });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.message).toBe(unknown.body.message);
      expect(await prisma.auditLog.count({ where: { action: 'auth.login.failure' } })).toBeGreaterThanOrEqual(2);
    });

    it('refuses protected routes without a session', async () => {
      await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    });

    it('refuses a forged access cookie', async () => {
      await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', 'ac_at=not.a.jwt').expect(401);
    });
  });

  describe('sessions', () => {
    it('rotates the refresh token and revokes the family when an old token is replayed', async () => {
      const { res: reg } = await signUp();
      const oldRefresh = cookieValue(reg, 'ac_rt')!;
      const csrf = 'manual-csrf';
      const cookies = (rt: string) => [`ac_rt=${rt}`, `ac_csrf=${csrf}`];

      const first = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookies(oldRefresh)).set('x-csrf-token', csrf);
      expect(first.status).toBe(200);
      const newRefresh = cookieValue(first, 'ac_rt')!;
      const newAccess = cookieValue(first, 'ac_at')!;
      expect(newRefresh).not.toBe(oldRefresh);
      await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', `ac_at=${newAccess}`).expect(200);

      // Replaying the rotated token = suspected theft.
      const replay = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookies(oldRefresh)).set('x-csrf-token', csrf);
      expect(replay.status).toBe(401);

      // The whole family is now dead, including the newest tokens.
      await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', `ac_at=${newAccess}`).expect(401);
      const again = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookies(newRefresh)).set('x-csrf-token', csrf);
      expect(again.status).toBe(401);
      // Both the replayed token and the (now revoked) newest token are logged as reuse.
      expect(await prisma.auditLog.count({ where: { action: 'auth.refresh.reuse_detected', actorId: reg.body.user.id } })).toBe(2);
    });

    it('logout ends the session immediately', async () => {
      const { c } = await signUp();
      await c.get('/api/v1/auth/me').expect(200);
      await c.post('/api/v1/auth/logout').expect(200);
      await c.get('/api/v1/auth/me').expect(401);
    });
  });

  describe('RBAC and admin actions (spec test 14)', () => {
    it('forbids non-admins from admin routes', async () => {
      const { c } = await signUp();
      const res = await c.get('/api/v1/admin/users');
      expect(res.status).toBe(403);
      await c.get('/api/v1/admin/audit-logs').expect(403);
    });

    it('lets an admin list users with pagination and without secrets', async () => {
      const { c } = await signInAdmin();
      const res = await c.get('/api/v1/admin/users?page=1&pageSize=5').expect(200);
      expect(res.body.items.length).toBeLessThanOrEqual(5);
      expect(res.body.total).toBeGreaterThan(0);
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash/);
      await c.get('/api/v1/admin/users?pageSize=1000').expect(400);
    });

    it('grants a role, takes effect on the next request, and is audited with the actor', async () => {
      const admin = await signInAdmin();
      const { c: user, res: reg } = await signUp();
      const userId: string = reg.body.user.id;
      await user.get('/api/v1/admin/users').expect(403);

      const granted = await admin.c.post(`/api/v1/admin/users/${userId}/roles`, { role: 'ADMIN' }).expect(200);
      expect(granted.body.roles).toEqual(expect.arrayContaining(['CUSTOMER', 'ADMIN']));
      await user.get('/api/v1/admin/users').expect(200); // roles come from the database, not the token

      const revoked = await admin.c.del(`/api/v1/admin/users/${userId}/roles/ADMIN`).expect(200);
      expect(revoked.body.roles).toEqual(['CUSTOMER']);
      await user.get('/api/v1/admin/users').expect(403);

      const logs = await prisma.auditLog.findMany({ where: { entityId: userId, action: { in: ['admin.role.granted', 'admin.role.revoked'] } } });
      expect(logs).toHaveLength(2);
      expect(logs.every((l) => l.actorId === admin.id)).toBe(true);

      const viaApi = await admin.c.get(`/api/v1/admin/audit-logs?actorId=${admin.id}&action=admin.role.granted`).expect(200);
      expect(viaApi.body.items.some((l: { entityId: string }) => l.entityId === userId)).toBe(true);
    });

    it('prevents an admin from removing their own ADMIN role or suspending themselves', async () => {
      const { c, id } = await signInAdmin();
      await c.del(`/api/v1/admin/users/${id}/roles/ADMIN`).expect(400);
      await c.post(`/api/v1/admin/users/${id}/suspend`, { reason: 'test' }).expect(400);
    });

    it('validates ids and roles', async () => {
      const { c } = await signInAdmin();
      await c.post('/api/v1/admin/users/not-a-uuid/roles', { role: 'CARRIER' }).expect(400);
      await c.post('/api/v1/admin/users/0190a000-0000-7000-8000-000000000000/roles', { role: 'KING' }).expect(400);
      await c.post('/api/v1/admin/users/0190a000-0000-7000-8000-000000000000/roles', { role: 'CARRIER' }).expect(404);
    });

    it('suspension cuts live sessions, blocks login, records the reason, and can be undone', async () => {
      const admin = await signInAdmin();
      const { c: user, res: reg, phone } = await signUp();
      const userId: string = reg.body.user.id;

      await admin.c.post(`/api/v1/admin/users/${userId}/suspend`, { reason: 'fraud report #12' }).expect(200);
      await user.get('/api/v1/auth/me').expect(401);
      const login = await (await client(app)).post('/api/v1/auth/login', { identifier: phone, password: PASSWORD });
      expect(login.status).toBe(403);
      expect(login.body.message).toBe('account_suspended');
      const log = await prisma.auditLog.findFirst({ where: { action: 'admin.user.suspended', entityId: userId } });
      expect(log?.metadata).toEqual({ reason: 'fraud report #12' });

      await admin.c.post(`/api/v1/admin/users/${userId}/reactivate`).expect(200);
      await (await client(app)).post('/api/v1/auth/login', { identifier: phone, password: PASSWORD }).expect(200);
    });
  });

  describe('platform', () => {
    it('health check reports the database', async () => {
      await request(app.getHttpServer()).get('/api/v1/health').expect(200, { status: 'ok' });
    });

    it('sends security headers and no x-powered-by', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/health');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('only allows listed CORS origins', async () => {
      const ok = await request(app.getHttpServer()).get('/api/v1/health').set('Origin', 'http://localhost:3000');
      expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      const bad = await request(app.getHttpServer()).get('/api/v1/health').set('Origin', 'https://evil.example');
      expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});

describe('rate limiting on sign-in', () => {
  it('returns 429 after the configured number of attempts', async () => {
    const app = await buildApp({ AUTH_RATE_LIMIT_PER_MINUTE: '3' });
    try {
      const c = await client(app);
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        statuses.push((await c.post('/api/v1/auth/login', { identifier: '0611111111', password: 'wrong-password' })).status);
      }
      expect(statuses).toEqual([401, 401, 401, 429]);
    } finally {
      await app.close();
    }
  });
});
