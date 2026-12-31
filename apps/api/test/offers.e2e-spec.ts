import type { NestExpressApplication } from '@nestjs/platform-express';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildApp, nextId, signInAdmin, signUp, type Client, acceptance } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plate = () => `${nextId().slice(0, 5)}-د-${Math.floor(Math.random() * 80) + 1}`;

describe('Phase 4 — trips, offers, bookings (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let marrakech: number;
  let agadir: number;
  let casa: number;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    const cities = await prisma.city.findMany();
    const id = (slug: string) => cities.find((c) => c.slug === slug)!.id;
    marrakech = id('marrakech');
    agadir = id('agadir');
    casa = id('casablanca');
  });

  afterAll(async () => {
    await app.close();
  });

  const item = (weightKg: number, extra: object = {}) => ({ category: 'FURNITURE', description: 'Armoire', quantity: 1, quantityUnit: 'PIECE', weightKg, lengthCm: 60, widthCm: 50, heightCm: 40, ...extra });

  async function publishedRequest(extra: object = {}) {
    const s = await signUp(app);
    const r = await s.c
      .post('/api/v1/requests', { pickupCityId: marrakech, pickupAddress: 'Gueliz, rue 7', dropoffCityId: agadir, pickupDate: inDays(4), flexibleDays: 1, items: [item(300)], ...extra })
      .expect(201);
    await s.c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(200);
    return { ...s, requestId: r.body.id as string };
  }

  async function verifiedCarrier(vehicle: object = {}) {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir', displayName: `Transport ${nextId().slice(0, 4)}`, whatsappPhone: '0661112233' }).expect(200);
    const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230, ...vehicle }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }

  const offer = (c: Client, requestId: string, vehicleId: string, priceMad: number, extra: object = {}) =>
    c.post(`/api/v1/requests/${requestId}/offers`, { vehicleId, priceCentimes: priceMad * 100, ...extra });

  describe('trips', () => {
    it('announces a return trip within the vehicle capacity, editable and cancellable by its owner only', async () => {
      const carrier = await verifiedCarrier();
      const base = { vehicleId: carrier.vehicleId, originCityId: agadir, destinationCityId: marrakech, departureDate: inDays(4), capacityKg: 1200, isReturn: true };
      await carrier.c.post('/api/v1/trips', { ...base, capacityKg: 2000 }).expect(400); // above the vehicle's payload
      await carrier.c.post('/api/v1/trips', { ...base, departureDate: inDays(-1) }).expect(400);
      const trip = await carrier.c.post('/api/v1/trips', { ...base, acceptedCategories: ['FURNITURE', 'APPLIANCES'], notes: 'Retour à vide, appelez 0661 11 22 33' }).expect(201);
      expect(trip.body).toMatchObject({ isReturn: true, capacityKg: 1200, reservedKg: 0, availableKg: 1200, status: 'OPEN' });
      expect(trip.body.notes).not.toContain('0661');

      const other = await verifiedCarrier();
      await other.c.get(`/api/v1/trips/${trip.body.id}`).expect(404);
      await other.c.patch(`/api/v1/trips/${trip.body.id}`, { capacityKg: 100 }).expect(404);
      await other.c.post('/api/v1/trips', { ...base, vehicleId: carrier.vehicleId }).expect(404); // someone else's vehicle

      await carrier.c.patch(`/api/v1/trips/${trip.body.id}`, { capacityKg: 1000 }).expect(200);
      expect((await carrier.c.get('/api/v1/trips/mine').expect(200)).body.items.map((t: { id: string }) => t.id)).toContain(trip.body.id);
      await carrier.c.post(`/api/v1/trips/${trip.body.id}/cancel`, { reason: 'Panne' }).expect(200);
      await carrier.c.patch(`/api/v1/trips/${trip.body.id}`, { capacityKg: 900 }).expect(409);
    });

    it('needs a verified vehicle', async () => {
      const s = await signUp(app, { role: 'CARRIER' });
      const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
      await s.c.post('/api/v1/trips', { vehicleId: v.body.id, originCityId: agadir, destinationCityId: casa, departureDate: inDays(2), capacityKg: 500 }).expect(409);
    });
  });

  describe('offers', () => {
    it('spec test 6: several carriers offer, the customer compares, only one is accepted and the others are closed', async () => {
      const customer = await publishedRequest();
      const a = await verifiedCarrier();
      const b = await verifiedCarrier();
      const c = await verifiedCarrier({ category: 'CAMIONNETTE', maxWeightKg: 3500 });

      const oa = await offer(a.c, customer.requestId, a.vehicleId, 1500, { includesLoading: true, notes: 'Disponible dès 8h, whatsapp 0661 00 00 00' }).expect(201);
      expect(oa.body.notes).toBe('Disponible dès 8h, whatsapp •••');
      expect((await customer.c.get(`/api/v1/requests/${customer.requestId}`).expect(200)).body.status).toBe('OFFERS_RECEIVED');
      const ob = await offer(b.c, customer.requestId, b.vehicleId, 1300).expect(201);
      const oc = await offer(c.c, customer.requestId, c.vehicleId, 1700).expect(201);
      await offer(a.c, customer.requestId, a.vehicleId, 1400).expect(409); // one live offer per carrier: revise instead

      const list = await customer.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200);
      expect(list.body.view).toBe('customer');
      expect(list.body.items).toHaveLength(3);
      const first = list.body.items.find((o: { id: string }) => o.id === oa.body.id);
      expect(first).toMatchObject({ priceCentimes: 150000, currency: 'MAD', includesLoading: true, carrier: { kind: 'carrier', verified: true }, vehicle: { category: 'FOURGON' } });
      expect(JSON.stringify(list.body)).not.toMatch(/plateNumber|phone|\+212/);

      // A carrier sees only its own offer.
      const seenByB = await b.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200);
      expect(seenByB.body.items.map((o: { id: string }) => o.id)).toEqual([ob.body.id]);

      await customer.c.post(`/api/v1/offers/${ob.body.id}/accept`, {}).expect(400); // explicit confirmation
      const acc = await customer.c.post(`/api/v1/offers/${ob.body.id}/accept`, await acceptance(app, ob.body.id)).expect(200);
      expect(acc.body.bookingId).toBeDefined();

      const after = await customer.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200);
      const status = Object.fromEntries(after.body.items.map((o: { id: string; status: string }) => [o.id, o.status]));
      expect(status).toEqual({ [oa.body.id]: 'CLOSED', [ob.body.id]: 'ACCEPTED', [oc.body.id]: 'CLOSED' });
      expect((await customer.c.get(`/api/v1/requests/${customer.requestId}`).expect(200)).body.status).toBe('BOOKED');

      await customer.c.post(`/api/v1/offers/${oa.body.id}/accept`, await acceptance(app, oa.body.id)).expect(409);
      await offer(c.c, customer.requestId, c.vehicleId, 1000).expect(409); // request no longer open
      expect(await prisma.booking.count({ where: { requestId: customer.requestId } })).toBe(1);
      const events = await prisma.requestStatusEvent.findMany({ where: { requestId: customer.requestId }, orderBy: { createdAt: 'asc' } });
      expect(events.map((e) => e.toStatus)).toEqual(['DRAFT', 'PUBLISHED', 'OFFERS_RECEIVED', 'BOOKED']);
    });

    it('spec test 7: concurrent acceptance of two offers books exactly one', async () => {
      const customer = await publishedRequest();
      const carriers = await Promise.all([verifiedCarrier(), verifiedCarrier(), verifiedCarrier()]);
      const offers = [];
      for (const [k, x] of carriers.entries()) offers.push((await offer(x.c, customer.requestId, x.vehicleId, 1000 + k * 100).expect(201)).body.id as string);

      const results = await Promise.all([...offers, offers[0]!].map(async (id) => customer.c.post(`/api/v1/offers/${id}/accept`, await acceptance(app, id))));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(3);
      expect(await prisma.booking.count({ where: { requestId: customer.requestId } })).toBe(1);
      expect(await prisma.offer.count({ where: { requestId: customer.requestId, status: 'ACCEPTED' } })).toBe(1);
      expect(await prisma.requestStatusEvent.count({ where: { requestId: customer.requestId, toStatus: 'BOOKED' } })).toBe(1);
    });

    it('refuses vehicles that cannot carry the load, own requests, and closed requests', async () => {
      const customer = await publishedRequest({ items: [item(1200)] });
      const small = await verifiedCarrier({ category: 'PICKUP', maxWeightKg: 1000 });
      const res = await offer(small.c, customer.requestId, small.vehicleId, 900).expect(422);
      expect(res.body.problems).toEqual(['over_capacity_weight']);

      const notMine = await verifiedCarrier();
      await offer(notMine.c, customer.requestId, small.vehicleId, 900).expect(404);
      await offer(customer.c, customer.requestId, small.vehicleId, 900).expect(404);

      const unverified = await signUp(app, { role: 'CARRIER' });
      const v = await unverified.c.post('/api/v1/vehicles', { category: 'TRUCK', plateNumber: plate(), maxWeightKg: 8000, bodyType: 'BOX', cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
      await offer(unverified.c, customer.requestId, v.body.id, 900).expect(409);

      await customer.c.post(`/api/v1/requests/${customer.requestId}/cancel`, { reason: 'Plus besoin' }).expect(200);
      const big = await verifiedCarrier({ category: 'TRUCK', bodyType: 'BOX', maxWeightKg: 8000 });
      await offer(big.c, customer.requestId, big.vehicleId, 900).expect(409);
    });

    it('keeps the full negotiation history: counter, revise, reject, withdraw', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 2000).expect(201);

      await carrier.c.post(`/api/v1/offers/${o.body.id}/counter`, { priceCentimes: 150000 }).expect(404); // customer-only
      await customer.c.post(`/api/v1/offers/${o.body.id}/counter`, { priceCentimes: 150000, message: 'Mon budget est 1500' }).expect(200);
      expect((await customer.c.get(`/api/v1/requests/${customer.requestId}`).expect(200)).body.status).toBe('NEGOTIATING');

      await customer.c.patch(`/api/v1/offers/${o.body.id}`, { priceCentimes: 1 }).expect(400);
      await customer.c.patch(`/api/v1/offers/${o.body.id}`, { priceCentimes: 160000 }).expect(404); // carrier-only
      const rev = await carrier.c.patch(`/api/v1/offers/${o.body.id}`, { priceCentimes: 170000, message: 'Je peux faire 1700' }).expect(200);
      expect(rev.body.priceCentimes).toBe(170000);
      expect(rev.body.events.map((e: { type: string; by: string; priceCentimes: number }) => [e.type, e.by, e.priceCentimes])).toEqual([
        ['CREATED', 'carrier', 200000],
        ['COUNTERED', 'customer', 150000],
        ['REVISED', 'carrier', 170000],
      ]);

      await customer.c.post(`/api/v1/offers/${o.body.id}/reject`, { reason: 'Trop cher' }).expect(200);
      await carrier.c.patch(`/api/v1/offers/${o.body.id}`, { priceCentimes: 160000 }).expect(409);
      await customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id)).expect(409);
      expect(await prisma.offerEvent.count({ where: { offerId: o.body.id } })).toBe(4);

      // After a rejection the carrier may try again with a new offer, then withdraw it.
      const again = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1600).expect(201);
      await carrier.c.post(`/api/v1/offers/${again.body.id}/withdraw`).expect(200);
      await carrier.c.post(`/api/v1/offers/${again.body.id}/withdraw`).expect(409);
      const mine = await carrier.c.get('/api/v1/offers/mine').expect(200);
      expect(mine.body.items.map((x: { status: string }) => x.status).sort()).toEqual(['REJECTED', 'WITHDRAWN']);
    });

    it('refuses an acceptance based on an older version of the offer, whatever changed', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1200, { includesLoading: true }).expect(201);
      const url = `/api/v1/offers/${o.body.id}/accept`;
      const shown = async () => (await customer.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200)).body.items[0].updatedAt as string;

      const first = await shown();
      await customer.c.post(url, { confirmed: true }).expect(400); // the version seen is mandatory
      await carrier.c.patch(`/api/v1/offers/${o.body.id}`, { priceCentimes: 190000 }).expect(200);
      expect((await customer.c.post(url, { confirmed: true, seenUpdatedAt: first }).expect(409)).body.message).toBe('offer_changed');

      // Same price, but the loading is no longer included.
      const second = await shown();
      await carrier.c.patch(`/api/v1/offers/${o.body.id}`, { includesLoading: false }).expect(200);
      await customer.c.post(url, { confirmed: true, seenUpdatedAt: second }).expect(409);
      expect(await prisma.booking.count({ where: { requestId: customer.requestId } })).toBe(0);

      const { body } = await customer.c.post(url, { confirmed: true, seenUpdatedAt: await shown() }).expect(200);
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: body.bookingId } })).agreedPriceCentimes).toBe(190000);
    });

    it('refuses the offer of a carrier who is no longer verified or active', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1200).expect(201);
      const accept = async () => customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id));
      const refused = async () => {
        const r = await accept();
        expect([r.status, r.body.message]).toEqual([409, 'carrier_not_eligible']);
      };

      await prisma.carrierProfile.update({ where: { userId: carrier.id }, data: { status: 'REJECTED' } });
      await refused();
      await prisma.carrierProfile.update({ where: { userId: carrier.id }, data: { status: 'VERIFIED' } });
      await prisma.user.update({ where: { id: carrier.id }, data: { status: 'SUSPENDED' } });
      await refused();
      await prisma.user.update({ where: { id: carrier.id }, data: { status: 'ACTIVE' } });
      await prisma.vehicle.update({ where: { id: carrier.vehicleId }, data: { status: 'REJECTED' } });
      await refused();
      await prisma.vehicle.update({ where: { id: carrier.vehicleId }, data: { status: 'VERIFIED' } });
      expect((await accept()).status).toBe(200);
    });

    it('refuses the offer of a company that lost its verification', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const company = await prisma.company.create({ data: { legalName: 'Trans Souss SARL', city: 'Agadir', phone: '+212528000000', status: 'VERIFIED', createdById: carrier.id } });
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1200).expect(201);
      await prisma.vehicle.update({ where: { id: carrier.vehicleId }, data: { ownerUserId: null, companyId: company.id } });
      const accept = async () => customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id));
      expect((await accept()).status).toBe(409); // the vehicle now belongs to someone else

      await prisma.offer.update({ where: { id: o.body.id }, data: { carrierUserId: null, companyId: company.id } });
      await prisma.company.update({ where: { id: company.id }, data: { status: 'REJECTED' } });
      expect((await accept()).body.message).toBe('carrier_not_eligible');
      await prisma.company.update({ where: { id: company.id }, data: { status: 'VERIFIED' } });
      expect((await accept()).status).toBe(200);
    });

    it('expired offers cannot be accepted until the carrier renews them', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1200, { validHours: 1 }).expect(201);
      await prisma.offer.update({ where: { id: o.body.id }, data: { validUntil: new Date(Date.now() - 1000) } });
      const list = await customer.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200);
      expect(list.body.items[0].status).toBe('EXPIRED');
      await customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id)).expect(409);
      await carrier.c.patch(`/api/v1/offers/${o.body.id}`, { validHours: 24 }).expect(200);
      await customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id)).expect(200);
    });

    it('cancelling a request closes its pending offers', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1200).expect(201);
      await customer.c.post(`/api/v1/requests/${customer.requestId}/cancel`, { reason: 'Reporté' }).expect(200);
      const mine = await carrier.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200);
      expect(mine.body.items[0]).toMatchObject({ id: o.body.id, status: 'CLOSED' });
    });
  });

  describe('trips + offers', () => {
    it('spec test 5 (part): an offer on a return trip reserves its capacity, never beyond it', async () => {
      const carrier = await verifiedCarrier();
      const trip = await carrier.c
        .post('/api/v1/trips', { vehicleId: carrier.vehicleId, originCityId: marrakech, destinationCityId: agadir, departureDate: inDays(4), capacityKg: 500, isReturn: true })
        .expect(201);

      const one = await publishedRequest({ items: [item(300)] });
      const two = await publishedRequest({ items: [item(300)] });
      const late = await publishedRequest({ items: [item(100)], pickupDate: inDays(9), flexibleDays: 0 });

      const o1 = await offer(carrier.c, one.requestId, carrier.vehicleId, 900, { tripId: trip.body.id }).expect(201);
      const o2 = await offer(carrier.c, two.requestId, carrier.vehicleId, 900, { tripId: trip.body.id }).expect(201);
      const bad = await offer(carrier.c, late.requestId, carrier.vehicleId, 900, { tripId: trip.body.id }).expect(422);
      expect(bad.body.problems).toEqual(['trip_date_mismatch']);

      // Both customers accept at the same time: 300 + 300 > 500, so only one booking may reserve the trip.
      const [r1, r2] = await Promise.all([
        one.c.post(`/api/v1/offers/${o1.body.id}/accept`, await acceptance(app, o1.body.id)),
        two.c.post(`/api/v1/offers/${o2.body.id}/accept`, await acceptance(app, o2.body.id)),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const t = await carrier.c.get(`/api/v1/trips/${trip.body.id}`).expect(200);
      expect(t.body).toMatchObject({ reservedKg: 300, availableKg: 200 });
      await carrier.c.patch(`/api/v1/trips/${trip.body.id}`, { capacityKg: 200 }).expect(409); // below reserved
      await carrier.c.post(`/api/v1/trips/${trip.body.id}/cancel`, { reason: 'x'.repeat(5) }).expect(409); // has a booking

      const loser = r1.status === 409 ? r1 : r2;
      expect(loser.body.message).toBe('trip_capacity_exceeded');
    });
  });

  describe('bookings', () => {
    it('reveals contacts and the address only to the two parties of the booking', async () => {
      const customer = await publishedRequest();
      const carrier = await verifiedCarrier();
      const o = await offer(carrier.c, customer.requestId, carrier.vehicleId, 1500).expect(201);
      const { body } = await customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id)).expect(200);

      const asCustomer = await customer.c.get(`/api/v1/bookings/${body.bookingId}`).expect(200);
      expect(asCustomer.body).toMatchObject({ as: 'customer', agreedPriceCentimes: 150000, paymentStatus: 'PENDING', carrier: { phone: '+212661112233', verified: true } });
      const asCarrier = await carrier.c.get(`/api/v1/requests/${customer.requestId}/booking`).expect(200);
      expect(asCarrier.body).toMatchObject({ as: 'carrier', customer: { phone: customer.phone.replace(/^0/, '+212') }, request: { pickupAddress: 'Gueliz, rue 7' } });

      const stranger = await verifiedCarrier();
      await stranger.c.get(`/api/v1/bookings/${body.bookingId}`).expect(404);
      await stranger.c.get(`/api/v1/requests/${customer.requestId}/booking`).expect(404);
      expect((await stranger.c.get('/api/v1/bookings/mine').expect(200)).body.total).toBe(0);
      expect((await customer.c.get('/api/v1/bookings/mine').expect(200)).body.items[0]).toMatchObject({ as: 'customer', counterpart: expect.stringContaining('Transport') });

      const admin = await signInAdmin(app);
      await admin.c.get(`/api/v1/bookings/${body.bookingId}`).expect(200);
      expect(await prisma.auditLog.count({ where: { action: 'offer.accepted', entityId: body.bookingId } })).toBe(1);
    });

    it('company managers offer with company vehicles; drivers cannot', async () => {
      const customer = await publishedRequest();
      const owner = await signUp(app);
      const company = await owner.c.post('/api/v1/companies', { legalName: `Trans ${nextId()}`, city: 'Agadir', phone: '0528000000' }).expect(201);
      const v = await owner.c.post('/api/v1/vehicles', { companyId: company.body.id, category: 'CAMIONNETTE', plateNumber: plate(), maxWeightKg: 3500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
      await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
      await prisma.company.update({ where: { id: company.body.id }, data: { status: 'VERIFIED' } });

      const driver = await signUp(app);
      await owner.c.post(`/api/v1/companies/${company.body.id}/members`, { identifier: driver.phone, role: 'DRIVER' }).expect(201);
      const inv = await driver.c.get('/api/v1/me/invitations').expect(200);
      await driver.c.post(`/api/v1/me/invitations/${inv.body[0].id}/accept`).expect(200);
      await offer(driver.c, customer.requestId, v.body.id, 1400).expect(404);

      const o = await offer(owner.c, customer.requestId, v.body.id, 1400).expect(201);
      const seen = await customer.c.get(`/api/v1/requests/${customer.requestId}/offers`).expect(200);
      expect(seen.body.items.find((x: { id: string }) => x.id === o.body.id).carrier).toMatchObject({ kind: 'company', verified: true });
    });
  });
});
