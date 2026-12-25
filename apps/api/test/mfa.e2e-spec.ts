import type { NestExpressApplication } from '@nestjs/platform-express';
import { base32Decode, hotp, stepAt } from '../src/auth/totp';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildApp, client, signInAdmin, signUp } from './helpers';

const code = (secret: string, offset = 0) => hotp(base32Decode(secret), stepAt(Date.now()) + offset);

describe('Phase 8 — admin MFA (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await buildApp({ ADMIN_MFA_REQUIRED: 'true' });
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('staff routes need a second factor; codes are single-use; recovery codes work once; refresh keeps the factor', async () => {
    const admin = await signInAdmin(app);
    const me = await admin.c.get('/api/v1/auth/me').expect(200);
    const email: string = me.body.email;
    expect(me.body.mfaEnabled).toBe(false);

    const blocked = await admin.c.get('/api/v1/admin/stats').expect(403);
    expect(blocked.body.message).toBe('mfa_required');

    // Enrolment: the secret is sealed at rest, active only after a valid code.
    const setup = await admin.c.post('/api/v1/auth/mfa/setup').expect(200);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(stored.mfaSecret).not.toContain(setup.body.secret);
    await admin.c.post('/api/v1/auth/mfa/enable', { code: '000000' }).expect(401);
    const enabled = await admin.c.post('/api/v1/auth/mfa/enable', { code: code(setup.body.secret) }).expect(200);
    expect(enabled.body.recoveryCodes).toHaveLength(8);
    await admin.c.get('/api/v1/admin/stats').expect(200); // this session proved the factor
    await admin.c.post('/api/v1/auth/mfa/setup').expect(409);

    // A new sign-in needs the factor; the code just used cannot be replayed.
    const login = (otp?: string) => client(app).then((c) => c.post('/api/v1/auth/login', { identifier: email, password: 'admin-password-long-enough', ...(otp ? { otp } : {}) }));
    expect((await login()).body.message).toBe('mfa_required');
    expect((await login(code(setup.body.secret))).body.message).toBe('invalid_otp');
    const c2 = await client(app);
    await c2.post('/api/v1/auth/login', { identifier: email, password: 'admin-password-long-enough', otp: code(setup.body.secret, 1) }).expect(200);
    await c2.get('/api/v1/admin/stats').expect(200);
    await c2.post('/api/v1/auth/refresh').expect(200);
    await c2.get('/api/v1/admin/stats').expect(200);

    // Recovery codes: once each, case and separators ignored.
    const recovery: string = enabled.body.recoveryCodes[0];
    const c3 = await client(app);
    await c3.post('/api/v1/auth/login', { identifier: email, password: 'admin-password-long-enough', otp: recovery.toUpperCase() }).expect(200);
    expect((await login(recovery)).body.message).toBe('invalid_otp');
    expect((await c3.get('/api/v1/auth/mfa').expect(200)).body).toMatchObject({ enabled: true, recoveryCodesLeft: 7, sessionVerified: true });

    // A wrong password never reveals that MFA exists.
    const wrong = await (await client(app)).post('/api/v1/auth/login', { identifier: email, password: 'not-the-password-at-all' });
    expect(wrong.body.message).toBe('invalid_credentials');

    // Disabling needs the password and a code.
    await c3.post('/api/v1/auth/mfa/disable', { password: 'nope-nope-nope', code: enabled.body.recoveryCodes[1] }).expect(401);
    await c3.post('/api/v1/auth/mfa/disable', { password: 'admin-password-long-enough', code: enabled.body.recoveryCodes[1] }).expect(200);
    await c3.get('/api/v1/admin/stats').expect(403);

    const actions = (await prisma.auditLog.findMany({ where: { actorId: admin.id, action: { startsWith: 'auth.mfa' } } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.mfa.enabled', 'auth.mfa.failure', 'auth.mfa.recovery_used', 'auth.mfa.disabled']));
  });

  it('regular users are unaffected, and can opt in', async () => {
    const u = await signUp(app);
    await u.c.get('/api/v1/requests/mine').expect(200);
    await u.c.get('/api/v1/admin/stats').expect(403); // role, not MFA
    expect((await u.c.get('/api/v1/auth/mfa').expect(200)).body.enabled).toBe(false);
  });
});
