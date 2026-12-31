import type { NestExpressApplication } from '@nestjs/platform-express';
import { MAX_MESSAGES_PER_MINUTE, MAX_UNANSWERED_MESSAGES, RESET_CODE_ATTEMPTS, moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { MessagesService } from '../src/messages/messages.service';
import { StorageService } from '../src/storage/storage.service';
import { PASSWORD, acceptance, buildApp, client, nextId, signInAdmin, signUp, type Client } from './helpers';

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

function ogg(seconds: number) {
  const page = (granule: bigint, payload: Buffer) => {
    const h = Buffer.alloc(27);
    h.write('OggS', 0, 'latin1');
    h.writeBigInt64LE(granule, 6);
    h[26] = 1;
    return Buffer.concat([h, Buffer.from([payload.length]), payload]);
  };
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  return Buffer.concat([page(0n, head), page(BigInt(seconds * 48_000), Buffer.alloc(100, 9))]);
}

describe('Messages and password recovery', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const city: Record<string, number> = {};

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    for (const c of await prisma.city.findMany()) city[c.slug] = c.id;
  });
  afterAll(() => app.close());

  async function customer() {
    const s = await signUp(app);
    const items = [{ category: 'PARCELS', description: 'Cartons', quantity: 4, quantityUnit: 'BOX', weightKg: 100, lengthCm: 60, widthCm: 50, heightCm: 40 }];
    const requestId = (await s.c.post('/api/v1/requests', { pickupCityId: city.marrakech, dropoffCityId: city.agadir, pickupDate: inDays(3), items }).expect(201)).body.id as string;
    await s.c.post(`/api/v1/requests/${requestId}/publish`, { confirmed: true }).expect(200);
    return { ...s, requestId };
  }
  async function carrier() {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir', displayName: 'Transport Souss' }).expect(200);
    const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: `${nextId().slice(0, 6)}-د-1`, maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }
  async function pair() {
    const cust = await customer();
    const carr = await carrier();
    const offerId = (await carr.c.post(`/api/v1/requests/${cust.requestId}/offers`, { vehicleId: carr.vehicleId, priceCentimes: 150_000 }).expect(201)).body.id as string;
    return { cust, carr, offerId };
  }
  const say = (c: Client, offerId: string, text: string) => c.post(`/api/v1/conversations/${offerId}/messages`, { text });
  const read = async (c: Client, offerId: string) => (await c.get(`/api/v1/conversations/${offerId}`).expect(200)).body;
  const accept = async (p: Awaited<ReturnType<typeof pair>>) => (await p.cust.c.post(`/api/v1/offers/${p.offerId}/accept`, await acceptance(app, p.offerId)).expect(200)).body.bookingId as string;
  const notices = (userId: string) => prisma.notification.count({ where: { userId, type: 'message.received' } });

  it('two sides agree inside the platform without either number showing before the booking', async () => {
    const p = await pair();
    const { cust, carr, offerId } = p;
    const stranger = await carrier();
    await stranger.c.get(`/api/v1/conversations/${offerId}`).expect(404);
    await say(stranger.c, offerId, 'bonjour').expect(404);

    const first = await say(cust.c, offerId, 'سلام، هل السعر يشمل التحميل؟ رقمي 0612345678').expect(201);
    expect(first.body).toMatchObject({ side: 'CUSTOMER', mine: true, redacted: true, text: 'سلام، هل السعر يشمل التحميل؟ رقمي •••' });
    await say(carr.c, offerId, '0661').expect(201);
    expect((await say(carr.c, offerId, '223344').expect(201)).body.text).toBe('•••');
    const stored = await prisma.message.findMany({ where: { offerId } });
    expect(JSON.stringify(stored)).not.toMatch(/0612345678|223344/);

    const seen = await read(carr.c, offerId);
    expect(seen).toMatchObject({ as: 'CARRIER', counterpart: null, canWrite: true, contactsAllowed: false, hasMore: false });
    expect(seen.items.map((m: { mine: boolean }) => m.mine)).toEqual([false, true, true]);
    expect((await read(cust.c, offerId)).counterpart).toBe('Transport Souss');

    // A number said aloud cannot be hidden: no recordings yet.
    const early = await cust.c.upload(`/api/v1/conversations/${offerId}/voice`, {}, { data: ogg(3), name: 'v.ogg' }).expect(409);
    expect(early.body.message).toBe('voice_after_booking');

    const bookingId = await accept(p);
    expect((await read(carr.c, offerId))).toMatchObject({ bookingId, counterpart: 'Test User', contactsAllowed: true });
    expect((await say(cust.c, offerId, 'رقم البواب 0699887766').expect(201)).body).toMatchObject({ redacted: false, text: 'رقم البواب 0699887766' });
    // What was hidden stays hidden.
    expect((await read(carr.c, offerId)).items[0].text).toContain('•••');
    expect((await cust.c.get(`/api/v1/bookings/${bookingId}`).expect(200)).body.offerId).toBe(offerId);

    const v = await cust.c.upload(`/api/v1/conversations/${offerId}/voice`, { durationSec: '3' }, { data: ogg(3), name: 'v.ogg' }).expect(201);
    expect(v.body).toMatchObject({ text: null, audio: { durationSec: 3 } });
    const link = await carr.c.get(`/api/v1/conversations/${offerId}/messages/${v.body.id}/audio`).expect(200);
    await carr.c.get(link.body.url).expect(200).expect('content-type', /audio\/ogg/);
    await stranger.c.get(`/api/v1/conversations/${offerId}/messages/${v.body.id}/audio`).expect(404);
    await cust.c.upload(`/api/v1/conversations/${offerId}/voice`, {}, { data: Buffer.from('<svg onload=alert(1)>'), name: 'v.ogg' }).expect(400);
  });

  it('one notice until it is read; unread counts and the list follow', async () => {
    const { cust, carr, offerId } = await pair();
    expect((await cust.c.get('/api/v1/conversations').expect(200)).body.total).toBe(0);
    await say(carr.c, offerId, 'un').expect(201);
    const two = await say(carr.c, offerId, 'deux').expect(201);
    expect(await notices(cust.id)).toBe(1);
    expect(await notices(carr.id)).toBe(0);
    expect((await cust.c.get('/api/v1/conversations/unread').expect(200)).body).toEqual({ total: 2, byOffer: { [offerId]: 2 } });
    expect((await carr.c.get('/api/v1/conversations/unread').expect(200)).body.total).toBe(0);
    const list = await cust.c.get('/api/v1/conversations').expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ offerId, unread: 2, last: { text: 'deux' } });

    await cust.c.post(`/api/v1/conversations/${offerId}/read`, { messageId: two.body.id }).expect(204);
    expect((await cust.c.get('/api/v1/conversations/unread').expect(200)).body.total).toBe(0);
    expect(await prisma.notification.count({ where: { userId: cust.id, type: 'message.received', readAt: null } })).toBe(0);
    await say(carr.c, offerId, 'trois').expect(201);
    expect(await notices(cust.id)).toBe(2);
    expect((await cust.c.get('/api/v1/conversations/unread').expect(200)).body.total).toBe(1);
  });

  it('cannot insist without an answer, flood, or write to a closed offer', async () => {
    const { cust, carr, offerId } = await pair();
    for (let i = 0; i < MAX_UNANSWERED_MESSAGES; i++) await say(carr.c, offerId, `m${i}`).expect(201);
    expect((await say(carr.c, offerId, 'encore').expect(409)).body.message).toBe('wait_for_reply');
    await say(cust.c, offerId, 'ok').expect(201);
    for (let i = MAX_UNANSWERED_MESSAGES; i < MAX_MESSAGES_PER_MINUTE; i++) {
      if (i === MAX_UNANSWERED_MESSAGES * 2) await say(cust.c, offerId, 'ok').expect(201);
      await say(carr.c, offerId, `m${i}`).expect(201);
    }
    await say(carr.c, offerId, 'trop').expect(429);

    await cust.c.post(`/api/v1/offers/${offerId}/reject`, {}).expect(200);
    expect((await read(carr.c, offerId)).canWrite).toBe(false);
    expect((await say(cust.c, offerId, 'non').expect(409)).body.message).toBe('conversation_closed');
  });

  it('older messages load in pages', async () => {
    const { cust, carr, offerId } = await pair();
    const t0 = Date.now() - 3_600_000;
    await prisma.message.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ offerId, senderId: carr.id, side: 'CARRIER' as const, text: `n${i}`, createdAt: new Date(t0 + i * 1000) })) });
    const last = await read(cust.c, offerId);
    expect([last.items.length, last.items[0].text, last.items[49].text, last.hasMore]).toEqual([50, 'n10', 'n59', true]);
    const older = (await cust.c.get(`/api/v1/conversations/${offerId}?before=${last.items[0].id}`).expect(200)).body;
    expect([older.items.length, older.items[0].text, older.items[9].text, older.hasMore]).toEqual([10, 'n0', 'n9', false]);
  });

  it('a company answers through its managers; its driver joins once booked', async () => {
    const cust = await customer();
    const boss = await signUp(app, { role: 'CARRIER' });
    const driver = await signUp(app, { role: 'CARRIER' });
    const companyId = (await boss.c.post('/api/v1/companies', { legalName: 'Trans SARL', city: 'Agadir', phone: '0528000000' }).expect(201)).body.id as string;
    await prisma.company.update({ where: { id: companyId }, data: { status: 'VERIFIED' } });
    await prisma.companyMember.create({ data: { companyId, userId: driver.id, role: 'DRIVER', status: 'ACTIVE' } });
    const v = await boss.c.post('/api/v1/vehicles', { companyId, category: 'FOURGON', plateNumber: `${nextId().slice(0, 6)}-ب-2`, maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED', assignedDriverId: driver.id } });
    const offerId = (await boss.c.post(`/api/v1/requests/${cust.requestId}/offers`, { vehicleId: v.body.id, priceCentimes: 100_000 }).expect(201)).body.id as string;
    await say(cust.c, offerId, 'bonjour').expect(201);
    expect([await notices(boss.id), await notices(driver.id)]).toEqual([1, 0]);
    await driver.c.get(`/api/v1/conversations/${offerId}`).expect(404);
    await cust.c.post(`/api/v1/offers/${offerId}/accept`, await acceptance(app, offerId)).expect(200);
    await say(driver.c, offerId, 'je suis en route').expect(201);
    await say(cust.c, offerId, 'merci').expect(201);
    expect([await notices(boss.id), await notices(driver.id)]).toEqual([1, 1]);
    expect((await driver.c.get('/api/v1/conversations').expect(200)).body.items[0]).toMatchObject({ offerId, as: 'CARRIER' });
  });

  it('staff read a conversation only through a report, and every reading is logged', async () => {
    const { cust, carr, offerId } = await pair();
    const admin = await signInAdmin(app);
    await cust.c.post(`/api/v1/conversations/${offerId}/report`, { reason: 'ABUSE' }).expect(409); // the carrier said nothing
    await say(carr.c, offerId, 'payez avant sinon...').expect(201);
    await admin.c.get(`/api/v1/conversations/${offerId}`).expect(404);
    await cust.c.post(`/api/v1/conversations/${offerId}/report`, { reason: 'FRAUD', note: 'demande une avance' }).expect(204);
    await cust.c.post(`/api/v1/conversations/${offerId}/report`, { reason: 'FRAUD' }).expect(409);
    expect((await read(cust.c, offerId)).reported).toBe(true);
    expect((await read(carr.c, offerId)).reported).toBe(false); // the other side is not told

    await cust.c.get('/api/v1/admin/message-reports').expect(403);
    const mine = (await admin.c.get('/api/v1/admin/message-reports?pageSize=100').expect(200)).body.items.find((r: { note: string }) => r.note === 'demande une avance');
    const detail = await admin.c.get(`/api/v1/admin/message-reports/${mine.id}`).expect(200);
    expect(detail.body.messages[0]).toMatchObject({ text: 'payez avant sinon...', senderId: carr.id });
    expect(await prisma.auditLog.count({ where: { action: 'admin.conversation.accessed', entityId: mine.id } })).toBe(1);
    await admin.c.post(`/api/v1/admin/message-reports/${mine.id}/resolve`, { note: 'averti' }).expect(204);
    await admin.c.post(`/api/v1/admin/message-reports/${mine.id}/resolve`, { note: 'averti' }).expect(409);
  });

  it('old conversations are deleted with their recordings, unless a transport or a report is open', async () => {
    const done = await pair();
    const running = await pair();
    const reported = await pair();
    const bookingId = await accept(done);
    await accept(running);
    const v = await done.cust.c.upload(`/api/v1/conversations/${done.offerId}/voice`, {}, { data: ogg(2), name: 'v.ogg' }).expect(201);
    for (const p of [running, reported]) await say(p.carr.c, p.offerId, 'bonjour').expect(201);
    await reported.cust.c.post(`/api/v1/conversations/${reported.offerId}/report`, { reason: 'SPAM' }).expect(204);
    await prisma.booking.update({ where: { id: bookingId }, data: { completedAt: new Date() } });
    const { audioKey } = await prisma.message.findUniqueOrThrow({ where: { id: v.body.id } });
    const svc = app.get(MessagesService);
    const left = (p: { offerId: string }) => prisma.message.count({ where: { offerId: p.offerId } });
    await svc.sweep(new Date(Date.now() + 179 * DAY));
    expect(await left(done)).toBe(1);
    await svc.sweep(new Date(Date.now() + 181 * DAY));
    expect([await left(done), await left(running), await left(reported)]).toEqual([0, 1, 1]);
    const { token } = app.get(StorageService).sign({ key: audioKey!, mime: 'audio/ogg', filename: 'voice.ogg' });
    await done.cust.c.get(`/api/v1/files/${token}`).expect(404);
    // Eight days after the end the conversation can be read, not continued.
    await prisma.booking.update({ where: { id: bookingId }, data: { completedAt: new Date(Date.now() - 8 * DAY) } });
    await say(done.cust.c, done.offerId, 'allo').expect(409);
  });

  describe('password', () => {
    const forgot = async (identifier: string) => (await client(app)).post('/api/v1/auth/password/forgot', { identifier }).expect(202);
    const reset = async (identifier: string, code: string, newPassword = 'another-long-password') => (await client(app)).post('/api/v1/auth/password/reset', { identifier, code, newPassword });
    const login = async (identifier: string, password: string) => (await (await client(app)).post('/api/v1/auth/login', { identifier, password })).status;
    const asked = async (userId: string) => {
      for (let i = 0; i < 50; i++) {
        if ((await prisma.passwordReset.findUnique({ where: { userId } }))?.requestedAt) return true;
        await new Promise((r) => setTimeout(r, 40));
      }
      return false;
    };

    it('request, one-time code read out by an administrator, new password, every device signed out', async () => {
      const admin = await signInAdmin(app);
      const user = await signUp(app);
      expect((await forgot(user.phone)).body).toEqual((await forgot('0600000001')).body); // says nothing about who has an account
      expect(await asked(user.id)).toBe(true);
      const waiting = (await admin.c.get('/api/v1/admin/password-resets').expect(200)).body.items.find((r: { userId: string }) => r.userId === user.id);
      expect(waiting.phone).toMatch(/^\+212/);
      await user.c.post(`/api/v1/admin/users/${user.id}/password-reset`).expect(403);
      const { code } = (await admin.c.post(`/api/v1/admin/users/${user.id}/password-reset`).expect(200)).body;
      expect(code).toMatch(/^\d{8}$/);
      expect((await prisma.passwordReset.findUniqueOrThrow({ where: { userId: user.id } })).codeHash).not.toContain(code);
      await forgot(user.phone); // a stranger asking again does not cancel the code
      expect((await reset(user.phone, code)).status).toBe(204);
      await user.c.get('/api/v1/auth/me').expect(401);
      expect([await login(user.phone, PASSWORD), await login(user.phone, 'another-long-password')]).toEqual([401, 200]);
      expect((await reset(user.phone, code)).status).toBe(401); // used once
      expect(await prisma.notification.count({ where: { userId: user.id, type: 'account.password_changed' } })).toBe(1);
    });

    it('a code dies after a few wrong tries or its time, and is refused with one same answer', async () => {
      const admin = await signInAdmin(app);
      const issue = async (id: string) => (await admin.c.post(`/api/v1/admin/users/${id}/password-reset`).expect(200)).body.code as string;
      const a = await signUp(app);
      const code = await issue(a.id);
      const wrong = code === '00000000' ? '00000001' : '00000000';
      const tries = await Promise.all(Array.from({ length: RESET_CODE_ATTEMPTS }, () => reset(a.phone, wrong)));
      expect(tries.map((r) => r.status)).toEqual(tries.map(() => 401));
      const dead = await reset(a.phone, code);
      expect([dead.status, dead.body.message]).toEqual([401, 'invalid_reset_code']);
      expect((await reset('0600000001', code)).body.message).toBe('invalid_reset_code');
      const fresh = await issue(a.id);
      await prisma.passwordReset.update({ where: { userId: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await reset(a.phone, fresh)).status).toBe(401);
      expect(await login(a.phone, PASSWORD)).toBe(200);
      const other = await signInAdmin(app);
      expect((await admin.c.post(`/api/v1/admin/users/${other.id}/password-reset`).expect(409)).body.message).toBe('staff_reset_not_allowed');
    });

    it('changing it while signed in needs the current one and signs out the other devices', async () => {
      const u = await signUp(app);
      const second = await client(app);
      await second.post('/api/v1/auth/login', { identifier: u.phone, password: PASSWORD }).expect(200);
      await u.c.post('/api/v1/me/password', { currentPassword: 'not-the-password', newPassword: 'another-long-password' }).expect(409);
      await u.c.post('/api/v1/me/password', { currentPassword: PASSWORD, newPassword: 'another-long-password' }).expect(204);
      await u.c.get('/api/v1/auth/me').expect(200);
      await second.get('/api/v1/auth/me').expect(401);
      expect(await login(u.phone, 'another-long-password')).toBe(200);
    });
  });
});
