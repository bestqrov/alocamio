import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildApp, nextId, signInAdmin, signUp, type Client } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Downloads a file as raw bytes (supertest does not buffer image/video bodies by default). */
async function binary(c: Client, url: string) {
  return c.agent
    .get(url)
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => chunks.push(d));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
}
const plate = () => `${nextId().slice(0, 5)}-ب-${Math.floor(Math.random() * 80) + 1}`;

function mp4(seconds: number) {
  const box = (type: string, body: Buffer) => {
    const h = Buffer.alloc(8);
    h.writeUInt32BE(8 + body.length, 0);
    h.write(type, 4, 'latin1');
    return Buffer.concat([h, body]);
  };
  const mv = Buffer.alloc(100);
  mv.writeUInt32BE(1000, 12);
  mv.writeUInt32BE(seconds * 1000, 16);
  return Buffer.concat([
    box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1')),
    box('moov', Buffer.concat([box('mvhd', mv), box('udta', box('\u00a9xyz', Buffer.from('+33.5731-007.5898/')))])),
    box('mdat', Buffer.alloc(32)),
  ]);
}

describe('Phase 3 — cargo & requests (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let photo: Buffer;
  let casa: number;
  let marrakech: number;
  let agadir: number;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
    photo = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#468' } })
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '33/1 34/1 0/1' } })
      .toBuffer();
    const cities = await prisma.city.findMany();
    const id = (slug: string) => cities.find((c) => c.slug === slug)!.id;
    casa = id('casablanca');
    marrakech = id('marrakech');
    agadir = id('agadir');
  });

  afterAll(async () => {
    await app.close();
  });

  const sofa = { category: 'FURNITURE', description: 'Canapé 3 places', quantity: 1, quantityUnit: 'PIECE', weightKg: 80, lengthCm: 220, widthCm: 90, heightCm: 85, fragile: true };
  const fridgeItem = { category: 'APPLIANCES', description: 'Réfrigérateur', quantity: 1, quantityUnit: 'PIECE', weightKg: 70, lengthCm: 60, widthCm: 65, heightCm: 180 };

  const completeDraft = (extra: object = {}) => ({
    pickupCityId: marrakech,
    pickupAddress: 'Derb 12, Médina',
    pickupLat: 31.6301,
    pickupLng: -7.9899,
    dropoffCityId: agadir,
    dropoffAddress: 'Hay Mohammadi, rue 5',
    pickupDate: inDays(3),
    pickupTimeFrom: '08:00',
    pickupTimeTo: '12:00',
    flexibleDays: 1,
    needsLoading: true,
    loadingBy: 'CARRIER',
    notes: 'Appelez-moi au 06 12 34 56 78 avant de venir',
    items: [sofa, fridgeItem],
    ...extra,
  });

  async function customer() {
    return signUp(app);
  }

  /** A carrier whose profile and vehicle an admin already verified (the review flow itself is covered in Phase 2 tests). */
  async function verifiedCarrier(vehicle: object = {}) {
    const s = await signUp(app, { role: 'CARRIER' });
    await s.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir' }).expect(200);
    const v = await s.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 300, cargoWidthCm: 170, cargoHeightCm: 170, ...vehicle }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: s.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
    return { ...s, vehicleId: v.body.id as string };
  }

  async function published(c: Client, extra: object = {}) {
    const r = await c.post('/api/v1/requests', completeDraft(extra)).expect(201);
    await c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(200);
    return r.body.id as string;
  }

  it('lists Moroccan cities publicly', async () => {
    const { c } = await customer();
    const res = await c.get('/api/v1/cities').expect(200);
    expect(res.body.length).toBeGreaterThan(30);
    expect(res.body.find((x: { slug: string }) => x.slug === 'casablanca')).toMatchObject({ nameAr: 'الدار البيضاء', nameFr: 'Casablanca' });
  });

  describe('services', () => {
    const id = async (slug: string) => (await prisma.city.findUniqueOrThrow({ where: { slug } })).id;

    it('tells local transport, motorcycle delivery and intercity apart, whatever the cargo', async () => {
      const { c } = await customer();
      const serviceOf = async (extra: object) => (await c.post('/api/v1/requests', completeDraft(extra)).expect(201)).body.serviceType;
      const inezgane = { pickupCityId: agadir, dropoffCityId: await id('inezgane'), pickupLat: null, pickupLng: null };
      expect(await serviceOf({})).toBe('INTERCITY');
      expect(await serviceOf(inezgane)).toBe('LOCAL_TRANSPORT');
      expect(await serviceOf({ ...inezgane, dropoffCityId: await id('ait-melloul'), preferredVehicleCategory: 'MOTORCYCLE' })).toBe('MOTO_DELIVERY');
      expect(await serviceOf({ dropoffCityId: null })).toBeNull();
      expect(await serviceOf({ items: [{ ...fridgeItem, category: 'FISH_SEAFOOD', requiresRefrigeration: true }] })).toBe('INTERCITY');
    });

    it('an admin opens a service per city; elsewhere the request stays a draft', async () => {
      const { c } = await customer();
      const oujda = await id('oujda');
      const moto = { pickupCityId: oujda, dropoffCityId: oujda, preferredVehicleCategory: 'MOTORCYCLE', pickupLat: null, pickupLng: null, items: [{ ...fridgeItem, weightKg: 5 }] };
      const r = (await c.post('/api/v1/requests', completeDraft(moto)).expect(201)).body;
      const publish = () => c.post(`/api/v1/requests/${r.id}/publish`, { confirmed: true });
      expect((await publish().expect(409)).body.message).toBe('service_not_available');
      expect((await c.get(`/api/v1/requests/${r.id}`).expect(200)).body.status).toBe('DRAFT');

      const change = { zone: 'oujda', service: 'MOTO_DELIVERY', enabled: true };
      await c.put('/api/v1/admin/services', change).expect(403);
      await c.get('/api/v1/admin/services').expect(403);
      const admin = await signInAdmin(app);
      await admin.c.put('/api/v1/admin/services', { ...change, zone: 'nowhere' }).expect(400);
      const zones = (await admin.c.put('/api/v1/admin/services', change).expect(200)).body as { zone: string; cities: { slug: string }[]; services: string[] }[];
      expect(zones.find((z) => z.zone === 'oujda')!.services).toContain('MOTO_DELIVERY');
      expect(zones.find((z) => z.zone === 'agadir')!.cities.map((x) => x.slug).sort()).toEqual(['agadir', 'ait-melloul', 'aourir', 'dcheira', 'drarga', 'inezgane', 'temsia']);
      const listed = (await c.get('/api/v1/cities').expect(200)).body.find((x: { slug: string }) => x.slug === 'oujda');
      expect(listed.services).toContain('MOTO_DELIVERY');
      await publish().expect(200);
      expect(await prisma.auditLog.count({ where: { action: 'admin.service.changed', actorId: admin.id } })).toBe(1);

      await admin.c.put('/api/v1/admin/services', { ...change, enabled: false }).expect(200);
      expect((await c.get(`/api/v1/requests/${r.id}`).expect(200)).body.status).toBe('PUBLISHED');
    });
  });

  describe('drafts', () => {
    it('saves an incomplete draft and reports what is missing (offline / step-by-step)', async () => {
      const { c } = await customer();
      const res = await c.post('/api/v1/requests', { pickupCityId: casa }).expect(201);
      expect(res.body).toMatchObject({ status: 'DRAFT', totalWeightKg: 0 });
      expect(res.body.problems).toEqual(['dropoff_city_required', 'pickup_date_required', 'items_required']);
      const events = await prisma.requestStatusEvent.findMany({ where: { requestId: res.body.id } });
      expect(events).toMatchObject([{ fromStatus: null, toStatus: 'DRAFT' }]);
    });

    it('rejects bad input: unknown city, coordinates outside Morocco, unknown fields, carriers', async () => {
      const { c } = await customer();
      await c.post('/api/v1/requests', { pickupCityId: 99999 }).expect(400);
      await c.post('/api/v1/requests', { pickupLat: 48.85, pickupLng: 2.35 }).expect(400);
      await c.post('/api/v1/requests', { status: 'PUBLISHED' }).expect(400);
      await c.post('/api/v1/requests', { customerId: '00000000-0000-0000-0000-000000000000' }).expect(400);
      await c.post('/api/v1/requests', { items: [{ ...sofa, weightKg: 0 }] }).expect(400);
      const { c: carrier } = await signUp(app, { role: 'CARRIER' });
      await carrier.post('/api/v1/requests', {}).expect(403);
    });

    it('replaces the draft on PUT, keeps weight totals in sync, and hides drafts from others', async () => {
      const { c } = await customer();
      const r = await c.post('/api/v1/requests', completeDraft()).expect(201);
      expect(r.body.totalWeightKg).toBe(150);
      const upd = await c.put(`/api/v1/requests/${r.body.id}`, completeDraft({ items: [sofa] })).expect(200);
      expect(upd.body.items).toHaveLength(1);
      expect(upd.body.totalWeightKg).toBe(80);

      const other = await customer();
      await other.c.get(`/api/v1/requests/${r.body.id}`).expect(404);
      await other.c.put(`/api/v1/requests/${r.body.id}`, completeDraft()).expect(404);
      await other.c.del(`/api/v1/requests/${r.body.id}`).expect(404);
      await other.c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(404);
    });
  });

  describe('publishing', () => {
    it('spec test 1: furniture request with weights and photos is published with a PostGIS distance', async () => {
      const { c } = await customer();
      const r = await c.post('/api/v1/requests', completeDraft()).expect(201);
      const up = await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: photo, name: 'sofa.jpg' }).expect(201);
      expect(up.body).toMatchObject({ kind: 'PHOTO', mimeType: 'image/webp', width: 1600, height: 1067 });

      await c.post(`/api/v1/requests/${r.body.id}/publish`, {}).expect(400); // explicit confirmation required
      const pub = await c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(200);
      expect(pub.body).toMatchObject({ status: 'PUBLISHED', totalWeightKg: 150 });
      expect(pub.body.distanceKm).toBeGreaterThan(190);
      expect(pub.body.distanceKm).toBeLessThan(220);
      expect(pub.body.items[0]).toMatchObject({ weightIsEstimate: true, dimensionsAreEstimate: true, fragile: true });

      // The stored photo has no EXIF/GPS.
      const asset = await prisma.mediaAsset.findFirstOrThrow({ where: { requestId: r.body.id } });
      const file = await binary(c, pub.body.media[0].url);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('image/webp');
      expect((await sharp(file.body as Buffer).metadata()).exif).toBeUndefined();
      expect(asset.sha256).toHaveLength(64);

      // Published requests are frozen.
      await c.put(`/api/v1/requests/${r.body.id}`, completeDraft()).expect(409);
      await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: photo, name: 'b.jpg' }).expect(409);
      await c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true }).expect(409);
    });

    it('refuses incomplete drafts, past dates and restricted goods', async () => {
      const { c } = await customer();
      const a = await c.post('/api/v1/requests', { pickupCityId: casa }).expect(201);
      const res = await c.post(`/api/v1/requests/${a.body.id}/publish`, { confirmed: true }).expect(422);
      expect(res.body.problems).toEqual(['dropoff_city_required', 'pickup_date_required', 'items_required']);

      const b = await c.post('/api/v1/requests', completeDraft({ pickupDate: inDays(-1) })).expect(201);
      expect((await c.post(`/api/v1/requests/${b.body.id}/publish`, { confirmed: true }).expect(422)).body.problems).toEqual(['pickup_date_in_past']);

      const d = await c.post('/api/v1/requests', completeDraft({ declaresRestrictedGoods: true })).expect(201);
      expect((await c.post(`/api/v1/requests/${d.body.id}/publish`, { confirmed: true }).expect(422)).body.problems).toEqual(['restricted_goods_not_supported']);

      const e = await c.post('/api/v1/requests', completeDraft({ loadingBy: null })).expect(201);
      expect((await c.post(`/api/v1/requests/${e.body.id}/publish`, { confirmed: true }).expect(422)).body.problems).toEqual(['loading_responsibility_required']);
    });

    it('publishes only once when two publish calls race', async () => {
      const { c } = await customer();
      const r = await c.post('/api/v1/requests', completeDraft()).expect(201);
      const results = await Promise.all([1, 2, 3].map(() => c.post(`/api/v1/requests/${r.body.id}/publish`, { confirmed: true })));
      expect(results.map((x) => x.status).sort()).toEqual([200, 409, 409]);
      const events = await prisma.requestStatusEvent.findMany({ where: { requestId: r.body.id, toStatus: 'PUBLISHED' } });
      expect(events).toHaveLength(1);
    });
  });

  describe('media', () => {
    it('accepts a short video with its location removed, and enforces limits', async () => {
      const { c } = await customer();
      const r = await c.post('/api/v1/requests', {}).expect(201);
      const v = await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: mp4(10), name: 'clip.mp4' }).expect(201);
      expect(v.body).toMatchObject({ kind: 'VIDEO', durationSec: 10, mimeType: 'video/mp4' });
      await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: mp4(5), name: 'b.mp4' }).expect(409); // one video max
      const r2 = await c.post('/api/v1/requests', {}).expect(201);
      await c.upload(`/api/v1/requests/${r2.body.id}/media`, {}, { data: mp4(45), name: 'long.mp4' }).expect(400);

      const stored = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: v.body.id } });
      const view = await c.get(`/api/v1/requests/${r.body.id}`).expect(200);
      const file = await binary(c, view.body.media[0].url);
      expect((file.body as Buffer).toString('latin1')).not.toContain('+33.5731');
      expect(stored.sizeBytes).toBeGreaterThan(0);
    });

    it('refuses non-media files, caps photos at 8 and lets the owner delete media', async () => {
      const { c } = await customer();
      const r = await c.post('/api/v1/requests', {}).expect(201);
      await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: Buffer.from('%PDF-1.4 x'), name: 'a.pdf' }).expect(400);
      await c.upload(`/api/v1/requests/${r.body.id}/media`, {}).expect(400);
      const small = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#000' } }).png().toBuffer();
      const ids: string[] = [];
      for (let i = 0; i < 8; i++) ids.push((await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: small, name: `p${i}.png` }).expect(201)).body.id);
      await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: small, name: 'p9.png' }).expect(409);

      const other = await customer();
      await other.c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: small, name: 'x.png' }).expect(404);
      await other.c.del(`/api/v1/requests/${r.body.id}/media/${ids[0]}`).expect(404);

      await c.del(`/api/v1/requests/${r.body.id}/media/${ids[0]}`).expect(204);
      expect(await prisma.mediaAsset.count({ where: { requestId: r.body.id } })).toBe(7);
      await c.del(`/api/v1/requests/${r.body.id}`).expect(204);
      expect(await prisma.transportRequest.findUnique({ where: { id: r.body.id } })).toBeNull();
      expect(await prisma.mediaAsset.count({ where: { requestId: r.body.id } })).toBe(0);
    });
  });

  describe('carrier feed', () => {
    it('acceptance: a published request appears for an eligible carrier, redacted, with match reasons', async () => {
      const { c } = await customer();
      const id = await published(c);
      const carrier = await verifiedCarrier();

      const feed = await carrier.c.get(`/api/v1/requests/available?pickupCityId=${marrakech}&pageSize=100`).expect(200);
      expect(feed.body.eligible).toBe(true);
      const item = feed.body.items.find((x: { id: string }) => x.id === id);
      expect(item).toBeDefined();
      expect(item.fits[0]).toMatchObject({ vehicleId: carrier.vehicleId, loadPercent: 10 });
      expect(item.fits[0].notes).toEqual(expect.arrayContaining(['weight_within_capacity', 'dimensions_fit']));

      const view = await carrier.c.get(`/api/v1/requests/${id}`).expect(200);
      expect(view.body.view).toBe('carrier');
      expect(view.body.pickupCity.slug).toBe('marrakech');
      expect(view.body.notes).toBe('Appelez-moi au ••• avant de venir');
      for (const hidden of ['pickupAddress', 'dropoffAddress', 'pickupLat', 'pickupLng', 'customerId', 'customer', 'cancelReason']) {
        expect(view.body).not.toHaveProperty(hidden);
      }
      expect(JSON.stringify(view.body)).not.toContain('Derb 12');
      expect(JSON.stringify(view.body)).not.toContain('31.6301');
    });

    it('spec test 4: cargo over the vehicle capacity is not offered to that carrier', async () => {
      const { c } = await customer();
      const heavy = await published(c, { items: [{ ...sofa, description: 'Palettes carrelage', category: 'CONSTRUCTION_MATERIALS', quantityUnit: 'BAG', weightKg: 2000, lengthCm: null, widthCm: null, heightCm: null }] });
      const small = await verifiedCarrier({ maxWeightKg: 1500 });
      const big = await verifiedCarrier({ category: 'TRUCK', bodyType: 'BOX', maxWeightKg: 8000, cargoLengthCm: 600, cargoWidthCm: 240, cargoHeightCm: 240 });

      const smallFeed = await small.c.get('/api/v1/requests/available?pageSize=100').expect(200);
      expect(smallFeed.body.items.map((x: { id: string }) => x.id)).not.toContain(heavy);
      await small.c.get(`/api/v1/requests/${heavy}`).expect(404);

      const bigFeed = await big.c.get('/api/v1/requests/available?pageSize=100').expect(200);
      expect(bigFeed.body.items.map((x: { id: string }) => x.id)).toContain(heavy);
    });

    it('a preferred class does not hide the request from other suitable vehicles; contacts in descriptions are hidden', async () => {
      const { c } = await customer();
      const id = await published(c, { preferredVehicleCategory: 'PICKUP', items: [{ ...sofa, description: 'Canapé, appelez 0612345678 ou ٠٦١٢٣٤٥٦٧٨' }] });
      const fourgon = await verifiedCarrier();
      const feed = await fourgon.c.get('/api/v1/requests/available?pageSize=100').expect(200);
      const hit = feed.body.items.find((x: { id: string }) => x.id === id);
      expect(hit.fits[0].notes).toContain('category_differs');
      expect(hit.items[0].description).toBe('Canapé, appelez ••• ou •••');
      expect((await c.get(`/api/v1/requests/${id}`).expect(200)).body.items[0].description).toContain('0612345678'); // the customer sees their own text
    });

    it('needs a verified carrier with a verified, compatible vehicle', async () => {
      const { c } = await customer();
      const chilled = await published(c, { items: [{ ...fridgeItem, category: 'FROZEN', description: 'Poisson congelé', requiresRefrigeration: true, minTempC: -20, maxTempC: -15 }] });

      const unverified = await signUp(app, { role: 'CARRIER' });
      await unverified.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir' }).expect(200);
      await unverified.c.post('/api/v1/vehicles', { category: 'FOURGON', plateNumber: plate(), maxWeightKg: 1500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
      const none = await unverified.c.get('/api/v1/requests/available').expect(200);
      expect(none.body).toMatchObject({ eligible: false, items: [] });

      const dry = await verifiedCarrier();
      expect((await dry.c.get('/api/v1/requests/available?pageSize=100').expect(200)).body.items.map((x: { id: string }) => x.id)).not.toContain(chilled);

      const cold = await verifiedCarrier({ category: 'REFRIGERATED_TRUCK', refrigerated: true, minTempC: -25, maxTempC: 5, maxWeightKg: 5000 });
      const coldFeed = await cold.c.get('/api/v1/requests/available?pageSize=100').expect(200);
      const hit = coldFeed.body.items.find((x: { id: string }) => x.id === chilled);
      expect(hit.fits[0].notes).toContain('refrigerated');

      const plainCustomer = await customer();
      expect((await plainCustomer.c.get('/api/v1/requests/available').expect(200)).body.eligible).toBe(false);
      await plainCustomer.c.get(`/api/v1/requests/${chilled}`).expect(404);
    });

    it('company managers of a verified company see the feed for company vehicles', async () => {
      const { c } = await customer();
      const id = await published(c);
      const owner = await signUp(app);
      const company = await owner.c.post('/api/v1/companies', { legalName: `Trans ${nextId()}`, city: 'Agadir', phone: '0522000000' }).expect(201);
      const v = await owner.c.post('/api/v1/vehicles', { companyId: company.body.id, category: 'CAMIONNETTE', plateNumber: plate(), maxWeightKg: 3500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
      await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });
      expect((await owner.c.get('/api/v1/requests/available').expect(200)).body.eligible).toBe(false); // company not verified yet
      await prisma.company.update({ where: { id: company.body.id }, data: { status: 'VERIFIED' } });
      const feed = await owner.c.get('/api/v1/requests/available?pageSize=100').expect(200);
      expect(feed.body.items.map((x: { id: string }) => x.id)).toContain(id);
    });
  });

  describe('cancellation', () => {
    it('spec test 11: cancellation is recorded with its reason, and removes the request from the feed', async () => {
      const { c, id: customerId } = await customer();
      const id = await published(c);
      await c.post(`/api/v1/requests/${id}/cancel`, {}).expect(400);
      const res = await c.post(`/api/v1/requests/${id}/cancel`, { reason: 'Déménagement reporté' }).expect(200);
      expect(res.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'Déménagement reporté' });
      const events = await prisma.requestStatusEvent.findMany({ where: { requestId: id }, orderBy: { createdAt: 'asc' } });
      expect(events.map((e) => [e.fromStatus, e.toStatus])).toEqual([
        [null, 'DRAFT'],
        ['DRAFT', 'PUBLISHED'],
        ['PUBLISHED', 'CANCELLED'],
      ]);
      expect(events[2]).toMatchObject({ actorId: customerId, reason: 'Déménagement reporté' });
      expect(await prisma.auditLog.count({ where: { action: 'request.cancelled', entityId: id } })).toBe(1);

      await c.post(`/api/v1/requests/${id}/cancel`, { reason: 'encore' }).expect(409);
      const carrier = await verifiedCarrier();
      await carrier.c.get(`/api/v1/requests/${id}`).expect(404);
    });
  });

  describe('listing and admin', () => {
    it('lists only my requests, filters by status, and staff can see everything', async () => {
      const { c } = await customer();
      const pub = await published(c);
      await c.post('/api/v1/requests', {}).expect(201);
      const all = await c.get('/api/v1/requests/mine').expect(200);
      expect(all.body.total).toBe(2);
      const onlyPub = await c.get('/api/v1/requests/mine?status=PUBLISHED').expect(200);
      expect(onlyPub.body.items.map((x: { id: string }) => x.id)).toEqual([pub]);

      await c.get('/api/v1/admin/requests').expect(403);
      const admin = await signInAdmin(app);
      const list = await admin.c.get('/api/v1/admin/requests?status=PUBLISHED&pageSize=100').expect(200);
      expect(list.body.items.map((x: { id: string }) => x.id)).toContain(pub);
      const full = await admin.c.get(`/api/v1/requests/${pub}`).expect(200);
      expect(full.body).toMatchObject({ view: 'owner', pickupAddress: 'Derb 12, Médina' });
    });
  });
});
