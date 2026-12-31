import type { NestExpressApplication } from '@nestjs/platform-express';
import { MAX_AREA_ALERTS_PER_DAY, moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { MatchNotifier } from '../src/matching/match-notifier.service';
import { buildApp, nextId, signUp, type Client } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const parcel = { category: 'PARCELS', description: 'Carton', quantity: 1, quantityUnit: 'BOX', weightKg: 5 };

describe('Local delivery', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const id: Record<string, number> = {};

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    for (const c of await prisma.city.findMany()) id[c.slug] = c.id;
  });
  afterAll(() => app.close());

  async function published(c: Client, extra: object = {}) {
    const body = { pickupCityId: id['ait-melloul'], dropoffCityId: id.agadir, pickupDate: inDays(1), items: [parcel], ...extra };
    const rid = (await c.post('/api/v1/requests', body).expect(201)).body.id as string;
    await c.post(`/api/v1/requests/${rid}/publish`, { confirmed: true }).expect(200);
    await app.get(MatchNotifier).idle();
    return rid;
  }
  async function rider(verified = true, vehicle: object = {}) {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir' }).expect(200);
    if (verified) await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    const v = await s.c.post('/api/v1/vehicles', { category: 'MOTORCYCLE', plateNumber: `${nextId().slice(0, 6)}-ب-1`, maxWeightKg: 40, ...vehicle }).expect(201);
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return s;
  }
  const area = (c: Client, extra: object = {}) => c.post('/api/v1/work-areas', { cityId: id.agadir, radiusKm: 20, ...extra });
  const told = async (userId: string, requestId: string) =>
    (await prisma.notification.findMany({ where: { userId, type: { in: ['cargo.match', 'cargo.nearby'] } } })).filter((n) => (n.data as { requestId: string }).requestId === requestId).map((n) => n.type);
  const feed = async (c: Client, q = '') => ((await c.get(`/api/v1/requests/available?pageSize=100${q}`).expect(200)).body.items as { id: string }[]).map((x) => x.id);

  it('a parcel from Ait Melloul to Agadir reaches a motorcycle that announced nothing', async () => {
    const near = await rider();
    await area(near.c).expect(201);
    const tooSmall = await rider(true, { maxWeightKg: 2 });
    await area(tooSmall.c).expect(201);
    const unverified = await rider(false);
    await area(unverified.c).expect(201);
    const elsewhere = await rider();
    await area(elsewhere.c, { cityId: id.casablanca }).expect(201);
    const narrow = await rider();
    await area(narrow.c, { radiusKm: 10 }).expect(201);
    const paused = await rider();
    const a = (await area(paused.c).expect(201)).body.id;
    await paused.c.patch(`/api/v1/work-areas/${a}`, { alerts: false }).expect(200);

    const cust = await signUp(app);
    const rid = await published(cust.c);
    expect(await told(near.id, rid)).toEqual(['cargo.nearby']);
    for (const s of [tooSmall, unverified, elsewhere, narrow, paused]) expect(await told(s.id, rid)).toEqual([]);
    // Pausing silences the phone; the request stays in the list.
    expect(await feed(paused.c, '&myAreas=true')).toContain(rid);
    expect(await feed(elsewhere.c, '&myAreas=true')).not.toContain(rid);
    expect(await feed(elsewhere.c)).toContain(rid);
  });

  it('intercity loads only on request, and one alert when a free vehicle matches too', async () => {
    const local = await rider();
    await area(local.c).expect(201);
    const both = await rider();
    await area(both.c, { intercity: true }).expect(201);
    const cust = await signUp(app);
    const rid = await published(cust.c, { dropoffCityId: id.marrakech });
    expect(await told(local.id, rid)).toEqual([]);
    expect(await told(both.id, rid)).toEqual(['cargo.nearby']);

    const v = await prisma.vehicle.findFirstOrThrow({ where: { ownerUserId: both.id } });
    await both.c.post('/api/v1/availabilities', { vehicleId: v.id, cityId: id.agadir, hours: 72 }).expect(201);
    expect(await told(both.id, await published(cust.c))).toEqual(['cargo.match']);
  });

  it('stops alerting after the daily number', async () => {
    const s = await rider();
    await area(s.c).expect(201);
    await prisma.notification.createMany({ data: Array.from({ length: MAX_AREA_ALERTS_PER_DAY }, () => ({ userId: s.id, type: 'cargo.nearby', data: {} })) });
    const rid = await published((await signUp(app)).c);
    expect(await told(s.id, rid)).toEqual([]);
    expect(await feed(s.c)).toContain(rid);
  });

  it('areas belong to their carrier or company', async () => {
    const s = await rider();
    const made = (await area(s.c).expect(201)).body;
    expect(made).toMatchObject({ company: null, radiusKm: 20, intercity: false, alerts: true, city: { slug: 'agadir' } });
    expect((await area(s.c).expect(409)).body.message).toBe('work_area_exists');
    await area(s.c, { cityId: id.tanger, radiusKm: 7 }).expect(400);
    const other = await rider();
    await other.c.patch(`/api/v1/work-areas/${made.id}`, { alerts: false }).expect(404);
    await other.c.del(`/api/v1/work-areas/${made.id}`).expect(404);
    await area((await signUp(app)).c).expect(403);
    const company = (await s.c.post('/api/v1/companies', { legalName: 'Trans Souss', city: 'Agadir', phone: s.phone }).expect(201)).body.id;
    await area(s.c, { companyId: company }).expect(201);
    await area(other.c, { companyId: company }).expect(403);
    expect((await s.c.get('/api/v1/work-areas').expect(200)).body.items).toHaveLength(2);
    await s.c.del(`/api/v1/work-areas/${made.id}`).expect(204);
    for (const slug of ['casablanca', 'rabat', 'fes', 'meknes', 'oujda', 'nador', 'safi', 'settat', 'tiznit', 'taza']) await area(s.c, { cityId: id[slug] }).expect(201);
    expect((await area(s.c).expect(409)).body.message).toBe('too_many_work_areas');
  });

  it('exact places give the real distance and stay hidden from carriers before a booking', async () => {
    const s = await rider();
    const cust = await signUp(app);
    const pins = { pickupLat: 30.33512, pickupLng: -9.50123, dropoffLat: 30.42001, dropoffLng: -9.58321 };
    const rid = await published(cust.c, pins);
    const res = (await s.c.get(`/api/v1/requests/${rid}`).expect(200)).body;
    expect(res.distanceKm).toBe(12);
    const text = JSON.stringify(res);
    for (const secret of ['30.33512', '9.50123', '30.42001', '9.58321']) expect(text).not.toContain(secret);
    const far = await cust.c.post('/api/v1/requests', { pickupCityId: id.agadir, pickupLat: 33.57, pickupLng: -7.58, items: [] });
    expect([far.status, far.body.message]).toEqual([400, 'position_far_from_city']);
  });

  it('new towns are open for transport, suburbs are local, new cargo kinds are accepted', async () => {
    const { c } = await signUp(app);
    const cities = (await c.get('/api/v1/cities').expect(200)).body as { slug: string; zone: string; services: string[] }[];
    expect(cities.length).toBeGreaterThan(100);
    const by = (slug: string) => cities.find((x) => x.slug === slug)!;
    expect(by('biougra').services).toEqual(['LOCAL_TRANSPORT', 'INTERCITY']);
    expect(by('drarga')).toMatchObject({ zone: 'agadir', services: ['MOTO_DELIVERY', 'LOCAL_TRANSPORT', 'INTERCITY'] });
    const rid = await published(c, { pickupCityId: id.drarga, preferredVehicleCategory: 'MOTORCYCLE', items: [{ ...parcel, category: 'DOCUMENTS', weightKg: 1 }, { ...parcel, category: 'SHOPPING', quantityUnit: 'BAG' }] });
    expect((await c.get(`/api/v1/requests/${rid}`).expect(200)).body.serviceType).toBe('MOTO_DELIVERY');
  });
});
