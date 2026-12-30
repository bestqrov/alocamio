import 'reflect-metadata';
import { randomInt } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

export const PASSWORD = 'a-long-test-password';

/** Random Moroccan mobile (06 + 8 digits): unique across spec files sharing one database. */
export const nextPhone = () => `06${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
export const nextId = () => String(randomInt(0, 1_000_000_000));

export async function buildApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_ACCESS_SECRET: 'integration-test-secret-0123456789abcdef',
    STORAGE_SIGNING_SECRET: 'integration-storage-secret-0123456789abc',
    STORAGE_DIR: mkdtempSync(join(tmpdir(), 'alocamio-files-')),
    LOG_LEVEL: 'silent',
    COOKIE_SECURE: 'false',
    ENABLE_SWAGGER: 'false',
    AUTH_RATE_LIMIT_PER_MINUTE: '1000',
    UPLOAD_RATE_LIMIT_PER_MINUTE: '1000',
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false, bufferLogs: true });
  configureApp(app, env);
  await app.init();
  return app;
}

export type Client = Awaited<ReturnType<typeof client>>;

/** A browser-like client: keeps cookies and sends the CSRF header like the web app does. */
export async function client(app: NestExpressApplication) {
  const agent = request.agent(app.getHttpServer());
  const { body } = await agent.get('/api/v1/auth/csrf').expect(200);
  const csrf: string = body.csrfToken;
  return {
    agent,
    get: (url: string) => agent.get(url),
    post: (url: string, data?: object) => agent.post(url).set('x-csrf-token', csrf).send(data),
    put: (url: string, data?: object) => agent.put(url).set('x-csrf-token', csrf).send(data),
    patch: (url: string, data?: object) => agent.patch(url).set('x-csrf-token', csrf).send(data),
    del: (url: string) => agent.delete(url).set('x-csrf-token', csrf),
    upload: (url: string, fields: Record<string, string>, file?: { data: Buffer; name: string }) => {
      const r = agent.post(url).set('x-csrf-token', csrf);
      for (const [k, v] of Object.entries(fields)) r.field(k, v);
      return file ? r.attach('file', file.data, file.name) : r;
    },
  };
}

export async function signUp(app: NestExpressApplication, extra: object = {}) {
  const c = await client(app);
  const phone = nextPhone();
  const res = await c.post('/api/v1/auth/register', { fullName: 'Test User', phone, password: PASSWORD, ...extra });
  return { c, res, phone, id: res.body.user?.id as string };
}

/** Body of an acceptance by a customer who has the offer's current version on screen. */
export async function acceptance(app: NestExpressApplication, offerId: string) {
  const { updatedAt } = await app.get(PrismaService).offer.findUniqueOrThrow({ where: { id: offerId } });
  return { confirmed: true, seenUpdatedAt: updatedAt.toISOString() };
}

export async function signInAdmin(app: NestExpressApplication) {
  const email = `admin${nextId()}@alocamio.test`;
  await createAdmin(
    { prisma: app.get(PrismaService), passwords: app.get(PasswordService), audit: app.get(AuditService) },
    { fullName: 'Admin', email, password: 'admin-password-long-enough' },
  );
  const c = await client(app);
  const res = await c.post('/api/v1/auth/login', { identifier: email, password: 'admin-password-long-enough' }).expect(200);
  return { c, id: res.body.user.id as string };
}

export function cookieValue(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.slice(name.length + 1);
}
