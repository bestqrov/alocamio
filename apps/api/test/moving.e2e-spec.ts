import type { NestExpressApplication } from '@nestjs/platform-express';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { MatchNotifier } from '../src/matching/match-notifier.service';
import { acceptance, buildApp, nextId, signUp, type Client } from './helpers';

const plate = () => `${nextId().slice(0, 6)}-د-4`;
const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const cargo = { category: 'MOVING', description: 'Déménagement complet', quantity: 1, quantityUnit: 'OTHER', weightKg: 1200, specialHandling: 'Piano, appelez 0612345678' };
const moving = { kind: 'FULL', size: 'ROOM_1', volumeM3: 10, pickupFloor: 3, pickupElevator: false, dropoffFloor: 1, dropoffElevator: true, helpers: 2, packing: true, dismantling: false };

describe('House moves', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let agadir: number;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    agadir = (await prisma.city.findUniqueOrThrow({ where: { slug: 'agadir' } })).id;
  });
  afterAll(() => app.close());

  const body = (extra: object = {}) => ({ pickupCityId: agadir, dropoffCityId: agadir, pickupAddress: 'Rue 12, n° 4', pickupDate: inDays(3), needsLoading: true, needsUnloading: true, loadingBy: 'CARRIER', items: [cargo], moving, ...extra });
  const publish = (c: Client, id: string) => c.post(`/api/v1/requests/${id}/publish`, { confirmed: true });
  async function published(c: Client, extra: object = {}) {
    const id = (await c.post('/api/v1/requests', body(extra)).expect(201)).body.id as string;
    await publish(c, id).expect(200);
    return id;
  }
  async function carrier(offersMoving: boolean, extra: object = {}) {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir' }).expect(200);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    const v = await s.c.post('/api/v1/vehicles', { category: 'CAMIONNETTE', plateNumber: plate(), maxWeightKg: 3500, cargoLengthCm: 430, cargoWidthCm: 200, cargoHeightCm: 210, offersMoving, ...extra }).expect(201);
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }
  const feed = async (c: Client) => (await c.get('/api/v1/requests/available?pageSize=100').expect(200)).body.items as { id: string; moving: object | null }[];
  const offer = (c: Client, requestId: string, vehicleId: string) => c.post(`/api/v1/requests/${requestId}/offers`, { vehicleId, priceCentimes: 90000, validHours: 48 });

  it('keeps the details of a draft, replaces them, and drops them when it is no longer a move', async () => {
    const { c } = await signUp(app);
    const made = await c.post('/api/v1/requests', body()).expect(201);
    expect(made.body.moving).toEqual(moving);
    const id = made.body.id;
    const changed = await c.put(`/api/v1/requests/${id}`, body({ moving: { kind: 'OFFICE', volumeM3: 20 } })).expect(200);
    expect(changed.body.moving).toMatchObject({ kind: 'OFFICE', size: null, volumeM3: 20, pickupFloor: null, helpers: 0 });
    expect(changed.body.problems).toEqual(['moving_floors_required']);
    expect((await publish(c, id)).body.problems).toEqual(['moving_floors_required']);
    const parcel = { category: 'PARCELS', description: 'Carton', quantity: 1, quantityUnit: 'BOX', weightKg: 5 };
    expect((await c.put(`/api/v1/requests/${id}`, body({ items: [parcel], moving: null })).expect(200)).body.moving).toBeNull();
    expect(await prisma.movingDetails.count({ where: { requestId: id } })).toBe(0);
    await c.put(`/api/v1/requests/${id}`, body()).expect(200);
    await c.del(`/api/v1/requests/${id}`).expect(204);
    expect(await prisma.movingDetails.count({ where: { requestId: id } })).toBe(0);
  });

  it('reaches only vehicles that do moves and are large enough; floors are shown, the address and phone are not', async () => {
    const cust = await signUp(app);
    const id = await published(cust.c);
    const mover = await carrier(true);
    const other = await carrier(false);
    const small = await carrier(true, { category: 'SMALL_UTILITY', maxWeightKg: 1500, cargoLengthCm: 170, cargoWidthCm: 120, cargoHeightCm: 110 });
    const seen = (await feed(mover.c)).find((x) => x.id === id);
    expect(seen?.moving).toMatchObject({ kind: 'FULL', volumeM3: 10, pickupFloor: 3, pickupElevator: false, helpers: 2 });
    const text = JSON.stringify((await mover.c.get(`/api/v1/requests/${id}`).expect(200)).body);
    expect(text).not.toContain('Rue 12');
    expect(text).not.toContain('0612345678');
    expect((await feed(other.c)).map((x) => x.id)).not.toContain(id);
    expect((await feed(small.c)).map((x) => x.id)).not.toContain(id);
    expect((await offer(other.c, id, other.vehicleId).expect(422)).body.problems).toEqual(['moving_not_offered']);
    expect((await offer(small.c, id, small.vehicleId).expect(422)).body.problems).toEqual(['over_capacity_volume']);

    // Turning the service on needs no new review.
    const on = await other.c.patch(`/api/v1/vehicles/${other.vehicleId}`, { offersMoving: true }).expect(200);
    expect(on.body).toMatchObject({ offersMoving: true, status: 'VERIFIED' });
    expect((await feed(other.c)).map((x) => x.id)).toContain(id);
  });

  it('a free vehicle that does moves is told about it; one that does not is not', async () => {
    const mover = await carrier(true);
    const other = await carrier(false);
    for (const s of [mover, other]) await s.c.post('/api/v1/availabilities', { vehicleId: s.vehicleId, cityId: agadir, hours: 72, capacityKg: 3000 }).expect(201);
    const cust = await signUp(app);
    const id = await published(cust.c, { pickupDate: inDays(1) });
    await app.get(MatchNotifier).idle();
    const told = async (userId: string) => (await prisma.notification.findMany({ where: { userId, type: 'cargo.match' } })).filter((n) => (n.data as { requestId: string }).requestId === id).length;
    expect(await told(mover.id)).toBe(1);
    expect(await told(other.id)).toBe(0);
  });

  it('the booking carries the moving details; the offer survives the carrier turning the service off', async () => {
    const cust = await signUp(app);
    const id = await published(cust.c);
    const mover = await carrier(true);
    const o = (await offer(mover.c, id, mover.vehicleId).expect(201)).body.id;
    await mover.c.patch(`/api/v1/vehicles/${mover.vehicleId}`, { offersMoving: false }).expect(200);
    const res = await cust.c.post(`/api/v1/offers/${o}/accept`, await acceptance(app, o));
    expect([200, 201]).toContain(res.status);
    const booking = await prisma.booking.findUniqueOrThrow({ where: { requestId: id } });
    expect((await mover.c.get(`/api/v1/bookings/${booking.id}`).expect(200)).body.request).toMatchObject({ pickupAddress: 'Rue 12, n° 4', moving: { volumeM3: 10, pickupFloor: 3 } });
  });

  it('a move published before the details existed is still visible to every suitable vehicle', async () => {
    const cust = await signUp(app);
    const id = await published(cust.c);
    await prisma.movingDetails.delete({ where: { requestId: id } });
    const other = await carrier(false);
    expect((await feed(other.c)).map((x) => x.id)).toContain(id);
  });
});
