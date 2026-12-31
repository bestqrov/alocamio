import type { NestExpressApplication } from '@nestjs/platform-express';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { DocumentExpiryService } from '../src/vehicles/document-expiry.service';
import { buildApp, nextId, signUp, type Client } from './helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const plate = () => `${nextId().slice(0, 6)}-ب-3`;
const addDays = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const today = moroccoToday();
const BOX = { cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 };
const SIZE = { lengthCm: 60, widthCm: 50, heightCm: 40 };
const furniture = { category: 'FURNITURE', description: 'Meubles', quantity: 1, quantityUnit: 'PIECE', weightKg: 300, ...SIZE };

describe('Vehicle suitability and document reminders', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let agadir: number;
  let casablanca: number;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    const id = async (slug: string) => (await prisma.city.findUniqueOrThrow({ where: { slug } })).id;
    [agadir, casablanca] = [await id('agadir'), await id('casablanca')];
  });
  afterAll(() => app.close());

  async function carrier() {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir' }).expect(200);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    return s;
  }
  async function vehicle(c: Client, extra: object = {}): Promise<string> {
    const v = await c.post('/api/v1/vehicles', { category: 'TRUCK', bodyType: 'BOX', plateNumber: plate(), maxWeightKg: 5000, ...BOX, ...extra }).expect(201);
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return v.body.id;
  }
  async function draft(c: Client, extra: object = {}): Promise<string> {
    return (await c.post('/api/v1/requests', { pickupCityId: agadir, dropoffCityId: casablanca, pickupDate: addDays(today, 3), items: [furniture], ...extra }).expect(201)).body.id;
  }
  const publish = (c: Client, id: string) => c.post(`/api/v1/requests/${id}/publish`, { confirmed: true });
  async function published(c: Client, extra: object = {}) {
    const id = await draft(c, extra);
    await publish(c, id).expect(200);
    return id;
  }
  const offer = (c: Client, requestId: string, body: object) => c.post(`/api/v1/requests/${requestId}/offers`, { priceCentimes: 100000, validHours: 48, ...body });
  const feed = async (c: Client) => (await c.get('/api/v1/requests/available?pageSize=100').expect(200)).body.items.map((x: { id: string }) => x.id) as string[];

  it('publishing needs the size of the cargo; a draft does not', async () => {
    const { c } = await signUp(app);
    const id = await draft(c, { items: [{ ...furniture, lengthCm: null }] });
    expect((await c.get(`/api/v1/requests/${id}`).expect(200)).body.problems).toEqual(['dimensions_required']);
    const refused = await publish(c, id);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body.problems).toEqual(['dimensions_required']);
    await published(c, { items: [{ ...furniture, category: 'CONSTRUCTION_MATERIALS', quantityUnit: 'BAG', lengthCm: null, widthCm: null, heightCm: null }] });
  });

  it('a new vehicle states its size, and a truck its body', async () => {
    const { c } = await carrier();
    const code = async (body: object) => (await c.post('/api/v1/vehicles', { plateNumber: plate(), maxWeightKg: 1000, ...body }).expect(400)).body.issues.map((i: { code: string }) => i.code);
    expect(await code({ category: 'FOURGON' })).toContain('cargo_dimensions_required');
    expect(await code({ category: 'TRUCK', ...BOX })).toContain('body_type_required');
  });

  it('a tipper neither sees furniture nor can offer for it; a closed truck can', async () => {
    const cust = await signUp(app);
    const id = await published(cust.c);
    const tipper = await carrier();
    const tipperId = await vehicle(tipper.c, { bodyType: 'TIPPER' });
    const closed = await carrier();
    const closedId = await vehicle(closed.c);
    expect(await feed(tipper.c)).not.toContain(id);
    expect(await feed(closed.c)).toContain(id);
    expect((await offer(tipper.c, id, { vehicleId: tipperId }).expect(422)).body.problems).toEqual(['body_not_suitable']);
    await offer(closed.c, id, { vehicleId: closedId }).expect(201);
  });

  it('an older vehicle without a size gets measured loads once it is completed, without a new review', async () => {
    const cust = await signUp(app);
    const id = await published(cust.c);
    const s = await carrier();
    const v = await vehicle(s.c);
    await prisma.vehicle.update({ where: { id: v }, data: { cargoLengthCm: null, cargoWidthCm: null, cargoHeightCm: null, bodyType: null } });
    expect(await feed(s.c)).not.toContain(id);
    expect((await offer(s.c, id, { vehicleId: v }).expect(422)).body.problems).toEqual(['vehicle_dimensions_missing']);
    const filled = await s.c.patch(`/api/v1/vehicles/${v}`, { ...BOX, bodyType: 'BOX' }).expect(200);
    expect(filled.body.status).toBe('VERIFIED');
    expect(await feed(s.c)).toContain(id);
    // Changing it afterwards is a change like any other.
    expect((await s.c.patch(`/api/v1/vehicles/${v}`, { bodyType: 'TIPPER' }).expect(200)).body.status).toBe('PENDING_VERIFICATION');
  });

  it('an offer made before sizes were required can still be accepted', async () => {
    const cust = await signUp(app);
    const id = await published(cust.c);
    const s = await carrier();
    const v = await vehicle(s.c);
    const o = (await offer(s.c, id, { vehicleId: v }).expect(201)).body.id;
    await prisma.vehicle.update({ where: { id: v }, data: { cargoLengthCm: null } });
    const { updatedAt } = await prisma.offer.findUniqueOrThrow({ where: { id: o } });
    const res = await cust.c.post(`/api/v1/offers/${o}/accept`, { confirmed: true, seenUpdatedAt: updatedAt.toISOString() });
    expect([200, 201]).toContain(res.status);
  });

  it('cargo ready only after the departure does not match the trip', async () => {
    const cust = await signUp(app);
    const late = await published(cust.c, { pickupTimeFrom: '15:00' });
    const early = await published(cust.c, { pickupTimeFrom: '07:00' });
    const s = await carrier();
    const v = await vehicle(s.c);
    const trip = (
      await s.c
        .post('/api/v1/trips', { vehicleId: v, originCityId: agadir, destinationCityId: casablanca, departureDate: addDays(today, 3), flexibleDays: 0, departureTimeFrom: '08:00', departureTimeTo: '10:00', capacityKg: 3000 })
        .expect(201)
    ).body.id;
    const ids = (await s.c.get(`/api/v1/trips/${trip}/matches`).expect(200)).body.items.map((m: { request: { id: string } }) => m.request.id);
    expect(ids).toContain(early);
    expect(ids).not.toContain(late);
    expect((await offer(s.c, late, { vehicleId: v, tripId: trip }).expect(422)).body.problems).toEqual(['trip_time_mismatch']);
    // The carrier may still offer outside this trip and agree on another hour.
    await offer(s.c, late, { vehicleId: v }).expect(201);
  });

  describe('document reminders', () => {
    const upload = async (c: Client, v: string, expiresOn: string, type = 'INSURANCE') =>
      (await c.upload(`/api/v1/vehicles/${v}/documents`, { type, expiresOn }, { data: PDF, name: 'a.pdf' }).expect(201)).body.id as string;
    const reminders = (userId: string) => prisma.notification.findMany({ where: { userId, type: { startsWith: 'document.' } }, orderBy: { createdAt: 'asc' } });

    it('reminds once 30 days before and once when it has ended, and never touches the vehicle', async () => {
      const sweeper = app.get(DocumentExpiryService);
      const s = await carrier();
      const v = await vehicle(s.c);
      const end = addDays(today, 40);
      await upload(s.c, v, end);
      await sweeper.sweep(today);
      expect(await reminders(s.id)).toHaveLength(0);

      await sweeper.sweep(addDays(end, -30));
      await sweeper.sweep(addDays(end, -29));
      await sweeper.sweep(end); // still valid on its last day
      const first = await reminders(s.id);
      expect(first.map((n) => n.type)).toEqual(['document.expiring']);
      expect(first[0]!.data).toMatchObject({ documentType: 'INSURANCE', expiresOn: end, vehicleId: v });

      await sweeper.sweep(addDays(end, 1));
      await sweeper.sweep(addDays(end, 2));
      expect((await reminders(s.id)).map((n) => n.type)).toEqual(['document.expiring', 'document.expired']);
      expect((await prisma.vehicle.findUniqueOrThrow({ where: { id: v } })).status).toBe('VERIFIED');
    });

    it('says nothing about a replaced document, a rejected one or a retired vehicle', async () => {
      const sweeper = app.get(DocumentExpiryService);
      const s = await carrier();
      const v = await vehicle(s.c);
      await upload(s.c, v, addDays(today, 5));
      await upload(s.c, v, addDays(today, 370));
      const rejected = await upload(s.c, v, addDays(today, 5), 'TECHNICAL_INSPECTION');
      await prisma.vehicleDocument.update({ where: { id: rejected }, data: { status: 'REJECTED' } });
      const retired = await vehicle(s.c);
      await upload(s.c, retired, addDays(today, 5));
      await s.c.post(`/api/v1/vehicles/${retired}/deactivate`).expect(200);
      await sweeper.sweep(today);
      expect(await reminders(s.id)).toHaveLength(0);
    });

    it('covers the driving licence, and company documents go to its managers', async () => {
      const sweeper = app.get(DocumentExpiryService);
      const s = await carrier();
      await s.c.upload('/api/v1/carrier/documents', { type: 'DRIVING_LICENSE', expiresOn: addDays(today, 10) }, { data: PDF, name: 'p.pdf' }).expect(201);
      const owner = await signUp(app);
      const company = (await owner.c.post('/api/v1/companies', { legalName: 'Trans Test', city: 'Agadir', phone: '0528000000' }).expect(201)).body.id;
      await owner.c.upload(`/api/v1/companies/${company}/documents`, { type: 'TRANSPORT_LICENSE', expiresOn: addDays(today, 10) }, { data: PDF, name: 't.pdf' }).expect(201);
      await sweeper.sweep(today);
      expect((await reminders(s.id)).map((n) => n.data)).toEqual([expect.objectContaining({ documentType: 'DRIVING_LICENSE' })]);
      expect((await reminders(owner.id)).map((n) => n.data)).toEqual([expect.objectContaining({ documentType: 'TRANSPORT_LICENSE', companyId: company })]);
    });
  });
});
