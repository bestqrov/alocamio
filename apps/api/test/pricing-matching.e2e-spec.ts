import type { NestExpressApplication } from '@nestjs/platform-express';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildApp, nextId, signInAdmin, signUp, acceptance } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plate = () => `${nextId().slice(0, 5)}-هـ-${Math.floor(Math.random() * 80) + 1}`;

// Test values only. They are not market prices and are never seeded.
const rules = (perKm: number) => ({
  roadFactor: 1.2,
  spreadPercent: 15,
  categories: { FOURGON: { baseCentimes: 20000, perKmCentimes: perKm, minCentimes: 30000 }, CAMIONNETTE: { baseCentimes: 30000, perKmCentimes: perKm + 200, minCentimes: 40000 } },
  refrigerationPercent: 20,
  fragilePercent: 10,
  specialHandlingPercent: 5,
  cargoCategoryPercent: {},
  loadingFeeCentimes: 10000,
  unloadingFeeCentimes: 10000,
  urgentPercent: 25,
  urgentWithinHours: 24,
});

describe('Phase 5 — pricing & matching (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const city: Record<string, number> = {};

  beforeAll(async () => {
    app = await buildApp({ MATCH_CORRIDOR_KM: '30' });
    prisma = app.get(PrismaService);
    for (const c of await prisma.city.findMany()) city[c.slug] = c.id;
    await prisma.pricingRuleSet.updateMany({ where: { active: true }, data: { active: false } });
  });

  afterAll(async () => {
    await prisma.pricingRuleSet.updateMany({ where: { active: true }, data: { active: false } });
    await app.close();
  });

  const item = (weightKg: number, extra: object = {}) => ({ category: 'FURNITURE', description: 'Meubles', quantity: 1, quantityUnit: 'PIECE', weightKg, lengthCm: 60, widthCm: 50, heightCm: 40, ...extra });

  async function request(from: string, to: string, extra: object = {}, publish = true) {
    const s = await signUp(app);
    const r = await s.c.post('/api/v1/requests', { pickupCityId: city[from], dropoffCityId: city[to], pickupDate: inDays(5), flexibleDays: 1, items: [item(400)], ...extra }).expect(201);
    if (publish) await s.c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(200);
    return { ...s, requestId: r.body.id as string };
  }

  async function verifiedCarrier(vehicle: object = {}) {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Casablanca', displayName: `Retour ${nextId().slice(0, 4)}` }).expect(200);
    const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230, ...vehicle }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }

  describe('reference price', () => {
    it('without admin rules there is no number, only "needs a carrier offer"', async () => {
      const r = await request('casablanca', 'rabat', {}, false);
      const est = await r.c.get(`/api/v1/requests/${r.requestId}/estimate`).expect(200);
      expect(est.body).toEqual({ available: false, reason: 'no_pricing_rules', currency: 'MAD', isEstimate: true, pricingVersion: null });
    });

    it('only admins manage versioned rules; publish stores the estimate with its version and factors', async () => {
      const someone = await signUp(app);
      await someone.c.post('/api/v1/admin/pricing-rules', { config: rules(500) }).expect(403);
      await someone.c.get('/api/v1/admin/pricing-rules').expect(403);

      const admin = await signInAdmin(app);
      await admin.c.post('/api/v1/admin/pricing-rules', { config: { ...rules(500), categories: {} } }).expect(400);
      await admin.c.post('/api/v1/admin/pricing-rules', { config: { ...rules(500), marketAverage: 1 } }).expect(400);
      const v1 = await admin.c.post('/api/v1/admin/pricing-rules', { config: rules(500), notes: 'pilot' }).expect(201);
      const v2 = await admin.c.post('/api/v1/admin/pricing-rules', { config: rules(800) }).expect(201);
      expect(v2.body.version).toBe(v1.body.version + 1);
      expect(v1.body.active).toBe(false);
      await admin.c.post(`/api/v1/admin/pricing-rules/${v1.body.id}/activate`).expect(200);

      const r = await request('casablanca', 'rabat', { needsLoading: true, loadingBy: 'CARRIER', items: [item(400, { fragile: true })] }, false);
      const draft = await r.c.get(`/api/v1/requests/${r.requestId}/estimate`).expect(200);
      expect(draft.body).toMatchObject({ available: true, currency: 'MAD', isEstimate: true, pricingVersion: v1.body.version });
      expect(draft.body.factors.map((f: { code: string }) => f.code)).toEqual(['distance', 'vehicle_category', 'fragile', 'loading', 'tolls_not_included']);
      expect(draft.body.minCentimes).toBeLessThan(draft.body.suggestedCentimes);
      expect(draft.body.suggestedCentimes % 1000).toBe(0);

      await r.c.post(`/api/v1/requests/${r.requestId}/publish`, { confirmed: true }).expect(200);
      const stored = await prisma.pricingCalculation.findFirstOrThrow({ where: { requestId: r.requestId } });
      expect(stored).toMatchObject({ available: true, pricingVersion: v1.body.version, suggestedCentimes: draft.body.suggestedCentimes });

      // Activating new rules does not rewrite what was already shown for a published request.
      await admin.c.post(`/api/v1/admin/pricing-rules/${v2.body.id}/activate`).expect(200);
      const view = await r.c.get(`/api/v1/requests/${r.requestId}`).expect(200);
      expect(view.body.estimate).toMatchObject({ pricingVersion: v1.body.version, suggestedCentimes: draft.body.suggestedCentimes });
      expect(await prisma.pricingRuleSet.count({ where: { active: true } })).toBe(1);

      // Carriers who can serve the request see the same reference.
      const carrier = await verifiedCarrier();
      const seen = await carrier.c.get(`/api/v1/requests/${r.requestId}`).expect(200);
      expect(seen.body.estimate.suggestedCentimes).toBe(draft.body.suggestedCentimes);

      // A class without rules gives a reason, not a number.
      const truck = await request('casablanca', 'rabat', { preferredVehicleCategory: 'TRUCK' }, false);
      expect((await truck.c.get(`/api/v1/requests/${truck.requestId}/estimate`).expect(200)).body).toMatchObject({ available: false, reason: 'category_not_priced' });

      await admin.c.post('/api/v1/admin/pricing-rules/deactivate').expect(204);
      expect((await truck.c.get(`/api/v1/requests/${truck.requestId}/estimate`).expect(200)).body.reason).toBe('no_pricing_rules');
      expect(await prisma.auditLog.count({ where: { action: 'admin.pricing.activated', actorId: admin.id } })).toBe(2);

      await someone.c.get(`/api/v1/requests/${r.requestId}/estimate`).expect(404);
    });
  });

  describe('return matching (spec test 5)', () => {
    const matchIds = (body: { items: { request: { id: string } }[] }) => body.items.map((x) => x.request.id);

    it('follows the cities on the route: an Agadir to Casablanca truck sees a load from Marrakech, both ways', async () => {
      const carrier = await verifiedCarrier();
      const base = { vehicleId: carrier.vehicleId, departureDate: inDays(5), flexibleDays: 1, capacityKg: 800 };
      const north = await carrier.c.post('/api/v1/trips', { ...base, originCityId: city.agadir, destinationCityId: city.casablanca }).expect(201);
      expect(north.body.via.map((c: { slug: string }) => c.slug)).toEqual(['marrakech', 'settat', 'berrechid']);
      const south = await carrier.c.post('/api/v1/trips', { ...base, originCityId: city.casablanca, destinationCityId: city.inezgane, isReturn: true }).expect(201);
      const direct = await carrier.c.post('/api/v1/trips', { ...base, originCityId: city.agadir, destinationCityId: city.casablanca, viaCityIds: [] }).expect(201);
      const coast = await carrier.c
        .post('/api/v1/trips', { ...base, originCityId: city.agadir, destinationCityId: city.casablanca, viaCityIds: [city.essaouira, city.safi, city['el-jadida']] })
        .expect(201);

      const toCasa = await request('marrakech', 'casablanca');
      const toAgadir = await request('marrakech', 'agadir');
      const fromSafi = await request('safi', 'casablanca');
      const of = async (id: string) => matchIds((await carrier.c.get(`/api/v1/trips/${id}/matches`).expect(200)).body);

      const n = await of(north.body.id);
      expect(n).toContain(toCasa.requestId);
      expect(n).not.toContain(toAgadir.requestId);
      expect(n).not.toContain(fromSafi.requestId);
      const so = await of(south.body.id);
      expect(so).toContain(toAgadir.requestId);
      expect(so).not.toContain(toCasa.requestId);
      expect(await of(direct.body.id)).not.toContain(toCasa.requestId);
      expect(await of(coast.body.id)).toContain(fromSafi.requestId);

      // The customer in Marrakech sees the truck passing by.
      const seen = await toCasa.c.get(`/api/v1/requests/${toCasa.requestId}/matches`).expect(200);
      expect(seen.body.items.map((x: { tripId: string }) => x.tripId)).toContain(north.body.id);

      // The route can be changed; a city cannot appear twice.
      const url = `/api/v1/trips/${direct.body.id}`;
      expect((await carrier.c.patch(url, { viaCityIds: [city.casablanca] }).expect(400)).body.message).toBe('route_city_repeated');
      expect((await carrier.c.patch(url, { viaCityIds: [999999] }).expect(400)).body.message).toBe('unknown_city');
      expect((await carrier.c.patch(url, { viaCityIds: [city.marrakech] }).expect(200)).body.via).toHaveLength(1);
      expect(await of(direct.body.id)).toContain(toCasa.requestId);
    });

    it('suggests the way back after an intercity booking, once', async () => {
      const carrier = await verifiedCarrier();
      const book = async (from: string, to: string) => {
        const r = await request(from, to);
        const offer = await carrier.c.post(`/api/v1/requests/${r.requestId}/offers`, { vehicleId: carrier.vehicleId, priceCentimes: 90000 }).expect(201);
        await r.c.post(`/api/v1/offers/${offer.body.id}/accept`, await acceptance(app, offer.body.id)).expect(200);
        return { ...r, bookingId: (await prisma.booking.findUniqueOrThrow({ where: { requestId: r.requestId } })).id };
      };
      const b = await book('casablanca', 'agadir');
      const url = `/api/v1/trips/return-suggestion/${b.bookingId}`;
      const { suggestion } = (await carrier.c.get(url).expect(200)).body;
      expect(suggestion).toMatchObject({ vehicleId: carrier.vehicleId, origin: { slug: 'agadir' }, destination: { slug: 'casablanca' }, departureDate: inDays(6), capacityKg: 1500 });
      await b.c.get(url).expect(404); // the customer has no use for it

      await carrier.c
        .post('/api/v1/trips', { vehicleId: suggestion.vehicleId, originCityId: suggestion.origin.id, destinationCityId: suggestion.destination.id, departureDate: suggestion.departureDate, capacityKg: suggestion.capacityKg, isReturn: true })
        .expect(201);
      expect((await carrier.c.get(url).expect(200)).body).toEqual({ suggestion: null });

      const local = await book('agadir', 'inezgane');
      expect((await carrier.c.get(`/api/v1/trips/return-suggestion/${local.bookingId}`).expect(200)).body).toEqual({ suggestion: null });
    });

    it('matches a return trip with requests on its way, in its direction, within capacity and dates — with reasons', async () => {
      const carrier = await verifiedCarrier();
      const trip = await carrier.c
        .post('/api/v1/trips', { vehicleId: carrier.vehicleId, originCityId: city.marrakech, destinationCityId: city.casablanca, departureDate: inDays(5), flexibleDays: 1, capacityKg: 800, isReturn: true })
        .expect(201);

      const onRoute = await request('marrakech', 'settat');
      const nearEnd = await request('settat', 'casablanca', { items: [item(300)] });
      const wrongWay = await request('casablanca', 'marrakech');
      const offRoute = await request('marrakech', 'agadir');
      const tooHeavy = await request('marrakech', 'casablanca', { items: [item(900)] });
      const tooLate = await request('marrakech', 'casablanca', { pickupDate: inDays(12), flexibleDays: 0 });
      const cold = await request('marrakech', 'casablanca', { items: [item(100, { category: 'FROZEN', requiresRefrigeration: true })] });

      const res = await carrier.c.get(`/api/v1/trips/${trip.body.id}/matches`).expect(200);
      const ids = res.body.items.map((x: { request: { id: string } }) => x.request.id);
      expect(ids).toEqual(expect.arrayContaining([onRoute.requestId, nearEnd.requestId]));
      for (const no of [wrongWay, offRoute, tooHeavy, tooLate, cold]) expect(ids).not.toContain(no.requestId);

      const hit = res.body.items.find((x: { request: { id: string } }) => x.request.id === onRoute.requestId);
      const codes = hit.reasons.map((r: { code: string }) => r.code);
      expect(codes).toEqual(['on_route', 'dates_compatible', 'capacity_available', 'vehicle_fits', 'return_trip']);
      expect(hit.reasons[0].pickupOffKm % 5).toBe(0);
      expect(hit.reasons[2]).toEqual({ code: 'capacity_available', availableKg: 800, loadKg: 400 });
      expect(JSON.stringify(hit.request)).not.toMatch(/pickupAddress|pickupLat|customerId/);

      // The customer sees the carriers passing by, with the same reasons.
      const seen = await onRoute.c.get(`/api/v1/requests/${onRoute.requestId}/matches`).expect(200);
      const m = seen.body.items.find((x: { tripId: string }) => x.tripId === trip.body.id);
      expect(m).toMatchObject({ isReturn: true, carrier: { kind: 'carrier', verified: true }, vehicle: { category: 'FOURGON' } });
      expect(JSON.stringify(m)).not.toMatch(/plateNumber|phone/);
      expect((await wrongWay.c.get(`/api/v1/requests/${wrongWay.requestId}/matches`).expect(200)).body.items.map((x: { tripId: string }) => x.tripId)).not.toContain(trip.body.id);

      // Others cannot use the endpoints to probe.
      const stranger = await verifiedCarrier();
      await stranger.c.get(`/api/v1/trips/${trip.body.id}/matches`).expect(404);
      await stranger.c.get(`/api/v1/requests/${onRoute.requestId}/matches`).expect(404);

      // The match leads to an offer on the trip, which reserves its capacity; capacity left shrinks for later matches.
      const offer = await carrier.c.post(`/api/v1/requests/${onRoute.requestId}/offers`, { vehicleId: carrier.vehicleId, tripId: trip.body.id, priceCentimes: 90000 }).expect(201);
      await onRoute.c.post(`/api/v1/offers/${offer.body.id}/accept`, await acceptance(app, offer.body.id)).expect(200);
      const after = await carrier.c.get(`/api/v1/trips/${trip.body.id}/matches`).expect(200);
      const ids2 = after.body.items.map((x: { request: { id: string } }) => x.request.id);
      expect(ids2).not.toContain(onRoute.requestId); // booked
      expect(ids2).toContain(nearEnd.requestId); // 300 kg still fits in the 400 kg left
      expect(after.body.trip).toMatchObject({ reservedKg: 400, availableKg: 400 });
    });

    it('hides trips of carriers who are not verified', async () => {
      const s = await signUp(app, { role: 'CARRIER' });
      await s.c.put('/api/v1/carrier/profile', { baseCity: 'Casablanca' }).expect(200);
      const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
      await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
      await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
      const trip = await s.c.post('/api/v1/trips', { vehicleId: v.body.id, originCityId: city.marrakech, destinationCityId: city.casablanca, departureDate: inDays(5), capacityKg: 800 }).expect(201);
      await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'REJECTED' } });

      const r = await request('marrakech', 'settat');
      const seen = await r.c.get(`/api/v1/requests/${r.requestId}/matches`).expect(200);
      expect(seen.body.items.map((x: { tripId: string }) => x.tripId)).not.toContain(trip.body.id);
    });
  });
});
