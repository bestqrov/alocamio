import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildApp, client, nextId, signInAdmin, signUp, type Client, acceptance } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plate = () => `${nextId().slice(0, 5)}-و-${Math.floor(Math.random() * 80) + 1}`;

describe('Phase 7 — delivery, disputes, ratings, admin (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const city: Record<string, number> = {};
  let photo: Buffer;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    for (const c of await prisma.city.findMany()) city[c.slug] = c.id;
    photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#a33' } }).jpeg().toBuffer();
  });

  afterAll(async () => {
    await app.close();
  });

  const item = (weightKg: number) => ({ category: 'FURNITURE', description: 'Salon marocain', quantity: 1, quantityUnit: 'PIECE', weightKg, lengthCm: 60, widthCm: 50, heightCm: 40 });

  async function publishedRequest(weightKg = 400) {
    const s = await signUp(app);
    const r = await s.c
      .post('/api/v1/requests', { pickupCityId: city.casablanca, pickupAddress: 'Maarif, rue 12', dropoffCityId: city.rabat, pickupDate: inDays(3), items: [item(weightKg)] })
      .expect(201);
    await s.c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(200);
    return { ...s, requestId: r.body.id as string };
  }

  async function verifiedCarrier() {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Casablanca', displayName: `Livraison ${nextId().slice(0, 4)}` }).expect(200);
    const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }

  /** Request → (trip) → offer → accept. Returns everything a test needs. */
  async function booked(opts: { withTrip?: boolean; carrier?: Awaited<ReturnType<typeof verifiedCarrier>> } = {}) {
    const customer = await publishedRequest();
    const carrier = opts.carrier ?? (await verifiedCarrier());
    let tripId: string | undefined;
    if (opts.withTrip) {
      const t = await carrier.c
        .post('/api/v1/trips', { vehicleId: carrier.vehicleId, originCityId: city.casablanca, destinationCityId: city.rabat, departureDate: inDays(3), capacityKg: 1000 })
        .expect(201);
      tripId = t.body.id;
    }
    const o = await carrier.c.post(`/api/v1/requests/${customer.requestId}/offers`, { vehicleId: carrier.vehicleId, priceCentimes: 90_000, ...(tripId ? { tripId } : {}) }).expect(201);
    const a = await customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id)).expect(200);
    return { customer, carrier, bookingId: a.body.bookingId as string, tripId, offerId: o.body.id as string };
  }

  const status = async (requestId: string) => (await prisma.transportRequest.findUniqueOrThrow({ where: { id: requestId } })).status;
  const types = async (c: Client) => ((await c.get('/api/v1/notifications?pageSize=100').expect(200)).body.items as { type: string }[]).map((n) => n.type);

  it('spec test 12: a complete, traceable transport, delivery confirmation and ratings', async () => {
    const { customer, carrier, bookingId } = await booked();
    const outsider = await signUp(app);
    const base = `/api/v1/bookings/${bookingId}`;

    // The carrier was told its offer was accepted; the customer was told an offer arrived.
    expect(await types(carrier.c)).toContain('offer.accepted');
    expect(await types(customer.c)).toContain('offer.received');

    // Only the carrier side moves the transport; outsiders see nothing.
    await customer.c.post(`${base}/start-pickup`).expect(403);
    await outsider.c.post(`${base}/start-pickup`).expect(404);
    await carrier.c.post(`${base}/picked-up`).expect(409); // steps cannot be skipped
    await carrier.c.post(`${base}/start-pickup`).expect(200);
    await carrier.c.post(`${base}/picked-up`).expect(200);
    await customer.c.post(`${base}/confirm-receipt`, { confirmed: true }).expect(409); // not delivered yet
    const delivered = await carrier.c.post(`${base}/delivered`, { note: 'Remis au gardien, appelez le 0612345678' }).expect(200);
    expect(delivered.body.request.status).toBe('DELIVERED_PENDING_CONFIRMATION');
    expect(delivered.body.deliveryNote).not.toContain('0612345678');

    // "Delivered" alone does not complete: the customer confirms receipt, explicitly.
    await carrier.c.post(`${base}/confirm-receipt`, { confirmed: true }).expect(403);
    await customer.c.post(`${base}/confirm-receipt`, {}).expect(400);
    await customer.c.post(`${base}/review`, { rating: 5 }).expect(409); // not completed yet
    const done = await customer.c.post(`${base}/confirm-receipt`, { confirmed: true }).expect(200);
    expect(done.body.request.status).toBe('COMPLETED');
    expect(done.body.completedAt).not.toBeNull();
    expect(done.body.timeline.map((e: { to: string }) => e.to)).toEqual([
      'DRAFT',
      'PUBLISHED',
      'OFFERS_RECEIVED',
      'BOOKED',
      'PICKUP_PENDING',
      'IN_TRANSIT',
      'DELIVERED_PENDING_CONFIRMATION',
      'COMPLETED',
    ]);
    expect(done.body.timeline.at(-1).by).toBe('customer');
    expect(done.body.timeline.at(-2).by).toBe('carrier');

    expect(await types(customer.c)).toEqual(expect.arrayContaining(['booking.pickup_started', 'booking.picked_up', 'booking.delivered']));
    expect(await types(carrier.c)).toContain('booking.completed');

    // Each side rates the other once.
    await outsider.c.post(`${base}/review`, { rating: 1 }).expect(404);
    await customer.c.post(`${base}/review`, { rating: 6 }).expect(400);
    await customer.c.post(`${base}/review`, { rating: 5, comment: 'Ponctuel et soigneux' }).expect(201);
    await customer.c.post(`${base}/review`, { rating: 1 }).expect(409);
    await carrier.c.post(`${base}/review`, { rating: 4 }).expect(201);
    const view = await customer.c.get(base).expect(200);
    expect(view.body.reviews.byCustomer).toMatchObject({ rating: 5, comment: 'Ponctuel et soigneux' });
    expect(view.body.reviews.byCarrier).toMatchObject({ rating: 4 });
    expect(await types(carrier.c)).toContain('review.received');

    // The rating follows the carrier on its next offers.
    const next = await publishedRequest();
    await carrier.c.post(`/api/v1/requests/${next.requestId}/offers`, { vehicleId: carrier.vehicleId, priceCentimes: 80_000 }).expect(201);
    const offers = await next.c.get(`/api/v1/requests/${next.requestId}/offers`).expect(200);
    expect(offers.body.items[0].rating).toEqual({ average: 5, count: 1 });

    // The payment is a declaration by the carrier, never a platform claim.
    await customer.c.post(`${base}/payment`, { method: 'CASH' }).expect(403);
    const paid = await carrier.c.post(`${base}/payment`, { method: 'CASH' }).expect(200);
    expect(paid.body).toMatchObject({ paymentStatus: 'CASH_REPORTED', paymentMethod: 'CASH' });
    await carrier.c.post(`${base}/payment`, { method: 'TRANSFER' }).expect(409);

    // Read state of notifications.
    const unread = (await customer.c.get('/api/v1/notifications/unread-count').expect(200)).body.unread;
    expect(unread).toBeGreaterThan(0);
    await customer.c.post('/api/v1/notifications/read', { all: true }).expect(200);
    expect((await customer.c.get('/api/v1/notifications/unread-count').expect(200)).body.unread).toBe(0);
    await customer.c.post('/api/v1/notifications/read', {}).expect(400);

    // Full audit trail of the transport.
    const actions = (await prisma.auditLog.findMany({ where: { entityId: bookingId }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['offer.accepted', 'booking.pickup_started', 'booking.picked_up', 'booking.delivered', 'booking.completed', 'review.created', 'booking.payment_reported']));
  });

  it('cancellation after booking needs a reason, releases the trip capacity, and is impossible after pickup', async () => {
    const a = await booked({ withTrip: true });
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: a.tripId! } })).reservedKg).toBe(400);
    await a.customer.c.post(`/api/v1/bookings/${a.bookingId}/cancel`, { reason: '' }).expect(400);
    const c = await a.customer.c.post(`/api/v1/bookings/${a.bookingId}/cancel`, { reason: 'Déménagement reporté' }).expect(200);
    expect(c.body).toMatchObject({ cancelReason: 'Déménagement reporté', cancelledBy: 'customer', paymentStatus: 'NOT_REQUIRED' });
    expect(await status(a.customer.requestId)).toBe('CANCELLED');
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: a.tripId! } })).reservedKg).toBe(0);
    expect(await types(a.carrier.c)).toContain('booking.cancelled');
    await a.carrier.c.post(`/api/v1/bookings/${a.bookingId}/start-pickup`).expect(409);

    const b = await booked();
    await b.carrier.c.post(`/api/v1/bookings/${b.bookingId}/start-pickup`).expect(200);
    await b.carrier.c.post(`/api/v1/bookings/${b.bookingId}/picked-up`).expect(200);
    const late = await b.customer.c.post(`/api/v1/bookings/${b.bookingId}/cancel`, { reason: 'Je change d’avis' }).expect(409);
    expect(late.body.message).toBe('booking_not_cancellable');
  });

  it('disputes: opened by a party with evidence, resolved only by an admin, with the outcome applied', async () => {
    const a = await booked({ withTrip: true });
    const base = `/api/v1/bookings/${a.bookingId}`;
    await a.carrier.c.post(`${base}/start-pickup`).expect(200);
    await a.carrier.c.post(`${base}/picked-up`).expect(200);

    const admin = await signInAdmin(app); // exists before the dispute, so it is notified
    const outsider = await signUp(app);
    await outsider.c.post(`${base}/disputes`, { reason: 'DAMAGED', description: 'Je ne suis pas concerné du tout' }).expect(404);
    await a.customer.c.post(`${base}/disputes`, { reason: 'DAMAGED', description: 'court' }).expect(400);
    const d = await a.customer.c.post(`${base}/disputes`, { reason: 'NOT_DELIVERED', description: 'Le camion est parti avec mes meubles, aucune nouvelle depuis 2 jours.' }).expect(201);
    expect(await status(a.customer.requestId)).toBe('DISPUTED');
    await a.carrier.c.post(`${base}/disputes`, { reason: 'PAYMENT', description: 'Deuxième litige en parallèle impossible' }).expect(409);
    await a.carrier.c.post(`${base}/delivered`, {}).expect(409); // frozen while disputed

    // Both parties may add photos; nobody else may see them.
    await a.carrier.c.upload(`/api/v1/disputes/${d.body.id}/photos`, {}, { data: photo, name: 'preuve.jpg' }).expect(201);
    await a.customer.c.upload(`/api/v1/disputes/${d.body.id}/photos`, {}, { data: Buffer.from('%PDF-1.4 nope'), name: 'x.jpg' }).expect(400);
    await outsider.c.get(`/api/v1/disputes/${d.body.id}`).expect(404);
    const seen = await a.customer.c.get(`/api/v1/disputes/${d.body.id}`).expect(200);
    expect(seen.body).toMatchObject({ status: 'OPEN', reason: 'NOT_DELIVERED', openedByMe: true, previousStatus: 'IN_TRANSIT' });
    expect(seen.body.attachments).toHaveLength(1);
    await a.customer.c.get(seen.body.attachments[0].url).expect(200).expect('content-type', /image\/webp/);

    // Support can read; only an admin decides.
    const support = await signUp(app);
    await prisma.userRole.create({ data: { userId: support.id, role: 'SUPPORT' } });
    const supportClient = await client(app);
    await supportClient.post('/api/v1/auth/login', { identifier: support.phone, password: 'a-long-test-password' }).expect(200);
    await supportClient.get('/api/v1/admin/disputes?status=OPEN').expect(200);
    await supportClient.post(`/api/v1/admin/disputes/${d.body.id}/resolve`, { outcome: 'CANCELLED', note: 'x y z' }).expect(403);
    await a.customer.c.post(`/api/v1/admin/disputes/${d.body.id}/resolve`, { outcome: 'COMPLETED', note: 'moi-même' }).expect(403);

    const list = await admin.c.get('/api/v1/admin/disputes?status=OPEN&pageSize=100').expect(200);
    expect(list.body.items.map((x: { id: string }) => x.id)).toContain(d.body.id);
    await admin.c.post(`/api/v1/admin/disputes/${d.body.id}/resolve`, { outcome: 'BOOKED', note: 'invalid outcome' }).expect(400);
    const resolved = await admin.c.post(`/api/v1/admin/disputes/${d.body.id}/resolve`, { outcome: 'CANCELLED', note: 'Transport non effectué, réservation annulée.' }).expect(200);
    expect(resolved.body).toMatchObject({ status: 'RESOLVED', outcome: 'CANCELLED' });
    expect(await status(a.customer.requestId)).toBe('CANCELLED');
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: a.tripId! } })).reservedKg).toBe(0);
    await admin.c.post(`/api/v1/admin/disputes/${d.body.id}/resolve`, { outcome: 'COMPLETED', note: 'second time' }).expect(409);
    await a.carrier.c.upload(`/api/v1/disputes/${d.body.id}/photos`, {}, { data: photo, name: 'p.jpg' }).expect(409);
    expect(await types(a.carrier.c)).toEqual(expect.arrayContaining(['dispute.opened', 'dispute.resolved']));
    expect(await types(admin.c)).toContain('dispute.opened');
    const view = await a.customer.c.get(base).expect(200);
    expect(view.body.cancelledBy).toBe('platform');
    expect(view.body.timeline.at(-1)).toMatchObject({ from: 'DISPUTED', to: 'CANCELLED', by: 'platform' });
  });

  it('a company driver assigned to the vehicle runs the transport but cannot cancel or rate', async () => {
    const owner = await signUp(app);
    const company = (await owner.c.post('/api/v1/companies', { legalName: `Atlas Fret ${nextId().slice(0, 4)}`, city: 'Casablanca', phone: '0522 11 22 33' }).expect(201)).body;
    await prisma.company.update({ where: { id: company.id }, data: { status: 'VERIFIED' } });
    const v = (await owner.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230, companyId: company.id }).expect(201)).body;
    await prisma.vehicle.update({ where: { id: v.id }, data: { status: 'VERIFIED' } });
    const driver = await signUp(app);
    await owner.c.post(`/api/v1/companies/${company.id}/members`, { identifier: driver.phone, role: 'DRIVER' }).expect(201);
    const inv = await driver.c.get('/api/v1/me/invitations').expect(200);
    await driver.c.post(`/api/v1/me/invitations/${inv.body[0].id}/accept`).expect(200);

    const customer = await publishedRequest();
    // Before assignment, the driver has no access to the company's bookings.
    const o = await owner.c.post(`/api/v1/requests/${customer.requestId}/offers`, { vehicleId: v.id, priceCentimes: 70_000 }).expect(201);
    const { bookingId } = (await customer.c.post(`/api/v1/offers/${o.body.id}/accept`, await acceptance(app, o.body.id)).expect(200)).body;
    await driver.c.get(`/api/v1/bookings/${bookingId}`).expect(404);

    await owner.c.put(`/api/v1/vehicles/${v.id}/driver`, { driverUserId: driver.id }).expect(200);
    const seen = await driver.c.get(`/api/v1/bookings/${bookingId}`).expect(200);
    expect(seen.body.as).toBe('driver');
    expect(seen.body.request.pickupAddress).toBe('Maarif, rue 12');
    expect((await driver.c.get('/api/v1/bookings/mine').expect(200)).body.items.map((b: { id: string }) => b.id)).toContain(bookingId);
    await driver.c.post(`/api/v1/bookings/${bookingId}/start-pickup`).expect(200);
    await driver.c.post(`/api/v1/bookings/${bookingId}/cancel`, { reason: 'Je ne peux pas' }).expect(403);
    await driver.c.post(`/api/v1/bookings/${bookingId}/picked-up`).expect(200);
    await driver.c.post(`/api/v1/bookings/${bookingId}/delivered`, {}).expect(200);
    await customer.c.post(`/api/v1/bookings/${bookingId}/confirm-receipt`, { confirmed: true }).expect(200);
    await driver.c.post(`/api/v1/bookings/${bookingId}/review`, { rating: 5 }).expect(403);
    await owner.c.post(`/api/v1/bookings/${bookingId}/review`, { rating: 5 }).expect(201);
    await customer.c.post(`/api/v1/bookings/${bookingId}/review`, { rating: 4 }).expect(201);
    const company2 = await prisma.review.findFirst({ where: { bookingId, authorSide: 'CUSTOMER' } });
    expect(company2).toMatchObject({ targetCompanyId: company.id, targetUserId: null });
    expect(await types(driver.c)).toContain('booking.completed');
  });

  it('admin stats and bookings list are staff-only', async () => {
    const someone = await signUp(app);
    await someone.c.get('/api/v1/admin/stats').expect(403);
    await someone.c.get('/api/v1/admin/bookings').expect(403);
    const admin = await signInAdmin(app);
    const s = await admin.c.get('/api/v1/admin/stats').expect(200);
    expect(s.body.users.total).toBeGreaterThan(0);
    expect(s.body.bookings.completed).toBeGreaterThan(0);
    expect(s.body.pilot.publishedRequests).toBeGreaterThanOrEqual(s.body.pilot.withOffer);
    expect(s.body.pendingVerifications).toEqual(expect.objectContaining({ carriers: expect.any(Number), vehicles: expect.any(Number) }));
    const b = await admin.c.get('/api/v1/admin/bookings?status=COMPLETED').expect(200);
    expect(b.body.items.every((x: { status: string }) => x.status === 'COMPLETED')).toBe(true);
  });
});
