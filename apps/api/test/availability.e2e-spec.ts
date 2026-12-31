import type { NestExpressApplication } from '@nestjs/platform-express';
import { moroccoToday } from '@alocamio/shared';
import webpush from 'web-push';
import { PrismaService } from '../src/prisma/prisma.service';
import { AvailabilitiesService } from '../src/offers/availabilities.service';
import { MatchNotifier } from '../src/matching/match-notifier.service';
import { PushService } from '../src/notifications/push.service';
import { acceptance, buildApp, nextId, signUp } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plate = () => `${nextId().slice(0, 5)}-و-${Math.floor(Math.random() * 80) + 1}`;
const vapid = webpush.generateVAPIDKeys();

describe('Planned trips and vehicles free now (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let notifier: MatchNotifier;
  const city: Record<string, number> = {};
  const at: Record<string, { lat: number; lng: number }> = {};

  beforeAll(async () => {
    app = await buildApp({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'https://example.test' });
    prisma = app.get(PrismaService);
    notifier = app.get(MatchNotifier);
    for (const c of await prisma.city.findMany()) {
      city[c.slug] = c.id;
      at[c.slug] = { lat: c.lat, lng: c.lng };
    }
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  async function carrier(vehicle: object = {}) {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir', displayName: `Dispo ${nextId().slice(0, 4)}` }).expect(200);
    const v = await s.c.post('/api/v1/vehicles', { category: 'TRUCK', plateNumber: plate(), maxWeightKg: 3000, bodyType: 'BOX', cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230, ...vehicle }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }

  async function request(from: string, to: string, weightKg = 400, extra: object = {}) {
    const s = await signUp(app);
    const items = [{ category: 'FURNITURE', description: 'Meubles', quantity: 1, quantityUnit: 'PIECE', weightKg, lengthCm: 60, widthCm: 50, heightCm: 40 }];
    const r = await s.c.post('/api/v1/requests', { pickupCityId: city[from], dropoffCityId: city[to], pickupDate: inDays(0), flexibleDays: 0, items, ...extra }).expect(201);
    await s.c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(200);
    await notifier.idle();
    return { ...s, requestId: r.body.id as string };
  }

  type C = Awaited<ReturnType<typeof carrier>>;
  type R = Awaited<ReturnType<typeof request>>;
  const trip = async (c: C, from: string, to: string, extra: object = {}) =>
    (await c.c.post('/api/v1/trips', { vehicleId: c.vehicleId, originCityId: city[from], destinationCityId: city[to], departureDate: inDays(0), capacityKg: 3000, ...extra }).expect(201)).body;
  const free = async (c: C, from: string, extra: object = {}) => (await c.c.post('/api/v1/availabilities', { vehicleId: c.vehicleId, cityId: city[from], ...extra }).expect(201)).body;
  const offer = (c: C, r: R, extra: object) => c.c.post(`/api/v1/requests/${r.requestId}/offers`, { vehicleId: c.vehicleId, priceCentimes: 100_000, ...extra });
  const accept = async (r: R, offerId: string) => r.c.post(`/api/v1/offers/${offerId}/accept`, await acceptance(app, offerId));
  const told = (userId: string, requestId: string) => prisma.notification.count({ where: { userId, type: 'cargo.match', data: { path: ['requestId'], equals: requestId } } });
  const seen = async (c: C, path: string) => (await c.c.get(`/api/v1/${path}/matches`).expect(200)).body.items.map((x: { request: { id: string } }) => x.request.id) as string[];

  it('a load from Marrakech reaches the passing truck and the parked one, not finished or expired ones', async () => {
    const passing = await carrier();
    await trip(passing, 'agadir', 'casablanca');
    const parked = await carrier();
    await free(parked, 'marrakech');
    const both = await carrier();
    await trip(both, 'agadir', 'casablanca');
    await free(both, 'marrakech', { destinationCityId: city.casablanca });

    const cancelled = await carrier();
    await cancelled.c.post(`/api/v1/trips/${(await trip(cancelled, 'agadir', 'casablanca')).id}/cancel`, { reason: 'panne' }).expect(200);
    const left = await carrier();
    await left.c.post(`/api/v1/trips/${(await trip(left, 'agadir', 'casablanca')).id}/depart`).expect(200);
    const done = await carrier();
    await done.c.post(`/api/v1/trips/${(await trip(done, 'agadir', 'casablanca')).id}/complete`).expect(200);
    const yesterday = await carrier();
    const old = await trip(yesterday, 'agadir', 'casablanca');
    await prisma.trip.update({ where: { id: old.id }, data: { departureDate: new Date(`${inDays(-1)}T00:00:00Z`) } });
    const ended = await carrier();
    await ended.c.post(`/api/v1/availabilities/${(await free(ended, 'marrakech')).id}/end`).expect(200);
    const expired = await carrier();
    const gone = await free(expired, 'marrakech');
    await prisma.vehicleAvailability.update({ where: { id: gone.id }, data: { availableFrom: new Date(Date.now() - 7_200_000), availableUntil: new Date(Date.now() - 1000) } });
    const far = await carrier();
    await free(far, 'tanger');
    const wrongWay = await carrier();
    await free(wrongWay, 'marrakech', { destinationCityId: city.agadir });
    const unverified = await carrier();
    await free(unverified, 'marrakech');
    await prisma.carrierProfile.update({ where: { userId: unverified.id }, data: { status: 'REJECTED' } });

    // Two days of flexibility: yesterday's trip would still overlap the dates if it had not ended.
    const r = await request('marrakech', 'casablanca', 400, { flexibleDays: 2 });
    for (const c of [passing, parked, both]) expect(await told(c.id, r.requestId)).toBe(1);
    for (const c of [cancelled, left, done, yesterday, ended, expired, far, wrongWay, unverified]) expect(await told(c.id, r.requestId)).toBe(0);
    expect(await told(r.id, r.requestId)).toBe(0);

    // Once only, whoever asks again.
    expect(await notifier.notifyFor(r.requestId)).toBe(0);
    await notifier.sweep();
    expect(await told(parked.id, r.requestId)).toBe(1);

    const list = (await r.c.get(`/api/v1/requests/${r.requestId}/matches`).expect(200)).body.items as { kind: string; id: string; tripId?: string; origin: { slug: string }; destination: unknown; reasons: { code: string }[] }[];
    expect(list.filter((x) => x.kind === 'trip')).toHaveLength(2);
    expect(list.filter((x) => x.kind === 'availability')).toHaveLength(2);
    expect(list.find((x) => x.kind === 'availability' && !x.destination)?.reasons[0]).toEqual({ code: 'near_pickup', pickupOffKm: 0 });
    expect(JSON.stringify(list)).not.toMatch(/plateNumber|"lat"|"lng"|phone/);

    const mine = (await yesterday.c.get('/api/v1/trips/mine').expect(200)).body.items[0];
    expect(mine).toMatchObject({ status: 'OPEN', expired: true });
    await yesterday.c.get(`/api/v1/trips/${old.id}/matches`).expect(409);
    expect((await offer(yesterday, r, { tripId: old.id }).expect(409)).body.message).toBe('trip_departed');
  });

  it('announces a vehicle: one per vehicle, a rounded position nobody else sees, extended in one tap, erased at the end', async () => {
    const c = await carrier();
    const a = await free(c, 'marrakech', { lat: at.marrakech!.lat + 0.01234, lng: at.marrakech!.lng });
    expect(a).toMatchObject({ status: 'ACTIVE', hasPosition: true, capacityKg: 3000, availableKg: 3000, maxDetourKm: 30, destination: null, via: [] });
    expect(Date.parse(a.availableUntil) - Date.parse(a.availableFrom)).toBe(24 * 3_600_000);
    const stored = await prisma.vehicleAvailability.findUniqueOrThrow({ where: { id: a.id } });
    expect(stored.lat).toBe(Math.round(stored.lat! * 100) / 100);

    const body = { vehicleId: c.vehicleId, cityId: city.agadir };
    expect((await c.c.post('/api/v1/availabilities', body).expect(409)).body.message).toBe('availability_exists');
    const other = await carrier();
    expect((await other.c.post('/api/v1/availabilities', { vehicleId: other.vehicleId, cityId: city.agadir, ...at.tanger }).expect(400)).body.message).toBe('position_far_from_city');
    await other.c.post('/api/v1/availabilities', body).expect(404);
    await other.c.patch(`/api/v1/availabilities/${a.id}`, { hours: 24 }).expect(404);
    await other.c.post(`/api/v1/availabilities/${a.id}/end`).expect(404);
    await other.c.get(`/api/v1/availabilities/${a.id}/matches`).expect(404);

    const longer = await c.c.patch(`/api/v1/availabilities/${a.id}`, { hours: 48 }).expect(200);
    expect(Date.parse(longer.body.availableUntil)).toBeGreaterThan(Date.parse(a.availableUntil));
    const heading = await c.c.patch(`/api/v1/availabilities/${a.id}`, { destinationCityId: city.casablanca }).expect(200);
    expect(heading.body.via.map((x: { slug: string }) => x.slug)).toEqual(['settat', 'berrechid']);
    await c.c.patch(`/api/v1/availabilities/${a.id}`, { destinationCityId: city.marrakech }).expect(400);
    await c.c.patch(`/api/v1/availabilities/${a.id}`, { capacityKg: 3001 }).expect(400);

    await prisma.vehicleAvailability.update({ where: { id: a.id }, data: { availableFrom: new Date(Date.now() - 7_200_000), availableUntil: new Date(Date.now() - 1000) } });
    expect((await c.c.get('/api/v1/availabilities/mine').expect(200)).body.items[0].status).toBe('ENDED');
    // Run out but not swept yet: extending it still works, and so does announcing the vehicle again.
    await c.c.patch(`/api/v1/availabilities/${a.id}`, { hours: 24 }).expect(200);
    await prisma.vehicleAvailability.update({ where: { id: a.id }, data: { availableUntil: new Date(Date.now() - 1000) } });
    const again = await free(c, 'agadir');
    expect(await prisma.vehicleAvailability.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: 'ENDED', lat: null, lng: null });
    await c.c.patch(`/api/v1/availabilities/${a.id}`, { hours: 24 }).expect(409);

    await prisma.vehicleAvailability.update({ where: { id: again.id }, data: { availableFrom: new Date(Date.now() - 7_200_000), availableUntil: new Date(Date.now() - 1000), lat: 1, lng: 1 } });
    expect(await app.get(AvailabilitiesService).sweep()).toBeGreaterThanOrEqual(1);
    expect(await prisma.vehicleAvailability.findUniqueOrThrow({ where: { id: again.id } })).toMatchObject({ status: 'ENDED', lat: null });
  });

  it('two announcements of the same vehicle at once: one wins', async () => {
    const c = await carrier();
    const body = { vehicleId: c.vehicleId, cityId: city.agadir };
    const codes = (await Promise.all([1, 2, 3].map(() => c.c.post('/api/v1/availabilities', body)))).map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409]);
  });

  it('offers from a free vehicle: room is taken on acceptance, given back on cancellation, and ending it closes the offers', async () => {
    const c = await carrier({ maxWeightKg: 1000 });
    const a = await free(c, 'marrakech');
    const [r1, r2, r3] = [await request('marrakech', 'rabat', 700), await request('marrakech', 'agadir', 700), await request('marrakech', 'safi', 200)];
    const o1 = (await offer(c, r1, { availabilityId: a.id }).expect(201)).body;
    const o2 = (await offer(c, r2, { availabilityId: a.id }).expect(201)).body;
    const o3 = (await offer(c, r3, { availabilityId: a.id }).expect(201)).body;
    expect(o1).toMatchObject({ availableNow: true, availabilityId: a.id, trip: null });
    const tomorrow = await request('casablanca', 'rabat', 100, { pickupDate: inDays(5) });
    expect((await offer(c, tomorrow, { availabilityId: a.id }).expect(422)).body.problems).toEqual(['availability_date_mismatch']);

    const answers = await Promise.all([accept(r1, o1.id), accept(r2, o2.id)]);
    expect(answers.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(answers.find((x) => x.status === 409)!.body.message).toBe('availability_capacity_exceeded');
    expect((await prisma.vehicleAvailability.findUniqueOrThrow({ where: { id: a.id } })).reservedKg).toBe(700);

    const won = answers.findIndex((x) => x.status === 200);
    await [r1, r2][won]!.c.post(`/api/v1/bookings/${answers[won]!.body.bookingId}/cancel`, { reason: 'changement' }).expect(200);
    expect((await prisma.vehicleAvailability.findUniqueOrThrow({ where: { id: a.id } })).reservedKg).toBe(0);

    await c.c.post(`/api/v1/availabilities/${a.id}/end`).expect(200);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: o3.id } })).status).toBe('CLOSED');
    expect((await accept(r3, o3.id)).status).toBe(409);
  });

  it('an offer sent in time can be accepted after the announcement ran out', async () => {
    const c = await carrier();
    const a = await free(c, 'marrakech');
    const r = await request('marrakech', 'rabat');
    const o = (await offer(c, r, { availabilityId: a.id }).expect(201)).body;
    await prisma.vehicleAvailability.update({ where: { id: a.id }, data: { availableFrom: new Date(Date.now() - 7_200_000), availableUntil: new Date(Date.now() - 1000) } });
    await app.get(AvailabilitiesService).sweep();
    expect((await accept(r, o.id)).status).toBe(200);
  });

  it('capacity is counted per stretch of road: what is unloaded in Marrakech leaves room from Marrakech', async () => {
    const c = await carrier();
    const t = await trip(c, 'agadir', 'casablanca', { capacityKg: 1000 });
    const south = await request('agadir', 'marrakech', 900);
    const north = await request('marrakech', 'casablanca', 800);
    const whole = await request('agadir', 'casablanca', 150);
    const through = (await offer(c, whole, { tripId: t.id }).expect(201)).body;
    const oSouth = (await offer(c, south, { tripId: t.id }).expect(201)).body;
    const booked = await accept(south, oSouth.id);
    expect(booked.status).toBe(200);

    const list = await seen(c, `trips/${t.id}`);
    expect(list).toContain(north.requestId);
    expect(list).not.toContain(whole.requestId);
    expect((await accept(whole, through.id)).body.message).toBe('trip_capacity_exceeded');
    const oNorth = (await offer(c, north, { tripId: t.id }).expect(201)).body;
    expect((await accept(north, oNorth.id)).status).toBe(200);
    // Never 1,700 on board: the heaviest moment is 900.
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: t.id } })).reservedKg).toBe(900);

    expect((await c.c.patch(`/api/v1/trips/${t.id}`, { viaCityIds: [] }).expect(409)).body.message).toBe('trip_has_bookings');
    await south.c.post(`/api/v1/bookings/${booked.body.bookingId}/cancel`, { reason: 'changement' }).expect(200);
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: t.id } })).reservedKg).toBe(800);

    // Gone: pending offers close, and it is not over while a booking is under way.
    expect((await c.c.post(`/api/v1/trips/${t.id}/complete`).expect(409)).body.message).toBe('trip_has_active_bookings');
    expect((await c.c.post(`/api/v1/trips/${t.id}/depart`).expect(200)).body.status).toBe('DEPARTED');
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: through.id } })).status).toBe('CLOSED');
    await c.c.post(`/api/v1/trips/${t.id}/depart`).expect(409);
    const stranger = await carrier();
    await stranger.c.post(`/api/v1/trips/${t.id}/complete`).expect(404);
    await prisma.transportRequest.update({ where: { id: north.requestId }, data: { status: 'COMPLETED' } });
    expect((await c.c.post(`/api/v1/trips/${t.id}/complete`).expect(200)).body.status).toBe('COMPLETED');
  });

  it('the carrier decides how far to go and whether to stop on the way', async () => {
    const c = await carrier();
    const near = await trip(c, 'casablanca', 'marrakech', { viaCityIds: [], maxDetourKm: 10 });
    const wide = await trip(c, 'casablanca', 'marrakech', { viaCityIds: [], maxDetourKm: 100 });
    const ends = await trip(c, 'agadir', 'casablanca', { acceptsAlongRoute: false });
    await c.c.post('/api/v1/trips', { vehicleId: c.vehicleId, originCityId: city.agadir, destinationCityId: city.safi, departureDate: inDays(0), capacityKg: 100, maxDetourKm: 101 }).expect(400);

    const elJadida = await request('el-jadida', 'marrakech');
    expect(await seen(c, `trips/${near.id}`)).not.toContain(elJadida.requestId);
    expect(await seen(c, `trips/${wide.id}`)).toContain(elJadida.requestId);

    const onTheWay = await request('marrakech', 'casablanca');
    const endToEnd = await request('inezgane', 'casablanca');
    const list = await seen(c, `trips/${ends.id}`);
    expect(list).toContain(endToEnd.requestId);
    expect(list).not.toContain(onTheWay.requestId);
  });

  it('announces the way back with the trip, and cancels it with the trip unless it is booked', async () => {
    const c = await carrier();
    const go = await trip(c, 'agadir', 'casablanca', { returnDate: inDays(1), capacityKg: 2000 });
    const back = (await c.c.get(`/api/v1/trips/${go.returnTripId}`).expect(200)).body;
    expect(back).toMatchObject({ isReturn: true, returnOfId: go.id, departureDate: inDays(1), capacityKg: 2000, origin: { slug: 'casablanca' }, destination: { slug: 'agadir' } });
    expect(back.via.map((x: { slug: string }) => x.slug)).toEqual(['berrechid', 'settat', 'marrakech']);
    await c.c.post(`/api/v1/trips/${go.id}/cancel`, { reason: 'panne' }).expect(200);
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: back.id } })).status).toBe('CANCELLED');

    const go2 = await trip(c, 'agadir', 'casablanca', { returnDate: inDays(1) });
    const r = await request('casablanca', 'agadir', 400, { pickupDate: inDays(1) });
    const o = (await offer(c, r, { tripId: go2.returnTripId }).expect(201)).body;
    expect((await accept(r, o.id)).status).toBe(200);
    await c.c.post(`/api/v1/trips/${go2.id}/cancel`, { reason: 'panne' }).expect(200);
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: go2.returnTripId } })).status).toBe('OPEN');
  });

  it('phone notifications: only known push services, sent once in the device’s language, forgotten when refused', async () => {
    const c = await carrier();
    await free(c, 'marrakech');
    expect((await c.c.get('/api/v1/push/config').expect(200)).body).toEqual({ enabled: true, publicKey: vapid.publicKey });
    const keys = { p256dh: vapid.publicKey, auth: 'A'.repeat(22) };
    await c.c.post('/api/v1/push/subscribe', { endpoint: 'https://internal.example/x', keys }).expect(400);
    const endpoint = `https://fcm.googleapis.com/fcm/send/${nextId()}`;
    await c.c.post('/api/v1/push/subscribe', { endpoint, keys, locale: 'fr' }).expect(204);

    const push = app.get(PushService);
    await prisma.notification.updateMany({ where: { pushedAt: null }, data: { pushedAt: new Date() } });
    const send = jest.spyOn(webpush, 'sendNotification').mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    const r = await request('marrakech', 'rabat');
    await Promise.all([push.flush(), push.flush()]);
    const mine = send.mock.calls.filter(([s]) => s.endpoint === endpoint);
    expect(mine).toHaveLength(1);
    expect(JSON.parse(String(mine[0]![1]))).toMatchObject({ body: expect.stringContaining('Marrakech → Rabat'), url: `/fr/requests/${r.requestId}` });
    await push.flush();
    expect(send.mock.calls.filter(([s]) => s.endpoint === endpoint)).toHaveLength(1);

    send.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    await request('marrakech', 'rabat');
    await push.flush();
    expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0);

    await c.c.post('/api/v1/push/subscribe', { endpoint, keys }).expect(204);
    const other = await signUp(app);
    await other.c.post('/api/v1/push/unsubscribe', { endpoint }).expect(204);
    expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(1);
    await c.c.post('/api/v1/push/unsubscribe', { endpoint }).expect(204);
    expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0);
  });

  it('without keys, phone notifications are off and nothing piles up', async () => {
    const plain = await buildApp();
    try {
      const s = await signUp(plain);
      expect((await s.c.get('/api/v1/push/config').expect(200)).body).toEqual({ enabled: false, publicKey: null });
      await s.c.post('/api/v1/push/subscribe', { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: vapid.publicKey, auth: 'A'.repeat(22) } }).expect(409);
    } finally {
      await plain.close();
    }
  });
});
