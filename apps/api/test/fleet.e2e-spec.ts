import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';
import { buildApp, nextId, signInAdmin, signUp, type Client } from './helpers';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 0x20), Buffer.from('\n%%EOF')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const plate = () => `${nextId().slice(0, 5)}-أ-${Math.floor(Math.random() * 80) + 1}`;

describe('Phase 2 — profiles, companies, vehicles, documents (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await buildApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const carrier = () => signUp(app, { role: 'CARRIER' });
  const customer = () => signUp(app);

  async function addVehicle(c: Client, extra: object = {}) {
    const res = await c.post('/api/v1/vehicles', { category: 'CAMIONNETTE', plateNumber: plate(), maxWeightKg: 3500, cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230, ...extra });
    return res;
  }

  async function uploadPdf(c: Client, vehicleId: string, type = 'CARTE_GRISE') {
    return c.upload(`/api/v1/vehicles/${vehicleId}/documents`, { type }, { data: PDF, name: 'scan.pdf' });
  }

  describe('profile', () => {
    it('updates name and locale, and refuses sensitive fields', async () => {
      const { c } = await customer();
      const res = await c.patch('/api/v1/me', { fullName: 'Nouveau Nom', locale: 'fr' }).expect(200);
      expect(res.body).toMatchObject({ fullName: 'Nouveau Nom', locale: 'fr' });
      await c.patch('/api/v1/me', { roles: ['ADMIN'] }).expect(400);
      await c.patch('/api/v1/me', { phone: '0612345678' }).expect(400);
    });
  });

  describe('carrier profile', () => {
    it('is only for carriers and starts unverified', async () => {
      const { c } = await carrier();
      await c.get('/api/v1/carrier/profile').expect(404);
      const saved = await c.put('/api/v1/carrier/profile', { baseCity: 'Marrakech', whatsappPhone: '0661 00 00 00' }).expect(200);
      expect(saved.body).toMatchObject({ baseCity: 'Marrakech', whatsappPhone: '+212661000000', status: 'PENDING' });

      const { c: cust } = await customer();
      await cust.put('/api/v1/carrier/profile', { baseCity: 'Rabat' }).expect(403);
    });

    it('gets the verified badge only from an admin, and the decision is audited', async () => {
      const { c, id } = await carrier();
      await c.put('/api/v1/carrier/profile', { baseCity: 'Agadir' }).expect(200);
      await c.post(`/api/v1/admin/carriers/${id}/review`, { decision: 'approve' }).expect(403);
      await c.put('/api/v1/carrier/profile', { baseCity: 'Agadir', status: 'VERIFIED' }).expect(400);

      const admin = await signInAdmin(app);
      await admin.c.post(`/api/v1/admin/carriers/${id}/review`, { decision: 'reject' }).expect(400); // reason required
      const early = await admin.c.post(`/api/v1/admin/carriers/${id}/review`, { decision: 'approve' });
      expect(early.status).toBe(409);
      expect(early.body.message).toBe('driving_license_required');
      const license = (await c.upload('/api/v1/carrier/documents', { type: 'DRIVING_LICENSE' }, { data: PDF, name: 'permis.pdf' }).expect(201)).body;
      await admin.c.post(`/api/v1/admin/account-documents/${license.id}/review`, { decision: 'approve' }).expect(200);
      const ok = await admin.c.post(`/api/v1/admin/carriers/${id}/review`, { decision: 'approve' }).expect(200);
      expect(ok.body.status).toBe('VERIFIED');
      expect(await prisma.auditLog.count({ where: { action: 'admin.carrier.reviewed', entityId: id, actorId: admin.id } })).toBe(1);
    });
  });

  describe('vehicles (spec test 3)', () => {
    it('adds a vehicle with a given capacity, pending verification', async () => {
      const { c, id } = await carrier();
      const res = await addVehicle(c, { maxWeightKg: 1500, cargoLengthCm: 300, cargoWidthCm: 180, cargoHeightCm: 170 });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ maxWeightKg: 1500, cargoLengthCm: 300, status: 'PENDING_VERIFICATION', ownerUserId: id, companyId: null });
    });

    it('refuses impossible capacities and server-controlled fields', async () => {
      const { c } = await carrier();
      expect((await addVehicle(c, { maxWeightKg: 0 })).status).toBe(400);
      expect((await addVehicle(c, { maxWeightKg: 250_000 })).status).toBe(400);
      expect((await addVehicle(c, { status: 'VERIFIED' })).status).toBe(400);
      expect((await addVehicle(c, { ownerUserId: '0190a000-0000-7000-8000-000000000000' })).status).toBe(400);
      expect((await addVehicle(c, { minTempC: 2, maxTempC: 8 })).status).toBe(400);
    });

    it('checks cross-field rules on the merged vehicle when patching', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c, { refrigerated: true, minTempC: 0, maxTempC: 6 })).body;
      await c.patch(`/api/v1/vehicles/${v.id}`, { refrigerated: false }).expect(400);
      await c.patch(`/api/v1/vehicles/${v.id}`, { minTempC: 10 }).expect(400);
    });

    it('rejects a duplicate plate written differently', async () => {
      const { c } = await carrier();
      const p = `${nextId().slice(0, 5)} أ 9`;
      expect((await addVehicle(c, { plateNumber: p })).status).toBe(201);
      const dup = await addVehicle(c, { plateNumber: p.replace(/ /g, ' | ') });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toBe('plate_exists');
    });

    it('a customer cannot register a personal vehicle', async () => {
      const { c } = await customer();
      expect((await addVehicle(c)).status).toBe(403);
    });

    it('never shows another user’s vehicle (anti-IDOR)', async () => {
      const owner = await carrier();
      const v = (await addVehicle(owner.c)).body;
      const other = await carrier();
      await other.c.get(`/api/v1/vehicles/${v.id}`).expect(404);
      await other.c.patch(`/api/v1/vehicles/${v.id}`, { make: 'Hack' }).expect(404);
      await other.c.post(`/api/v1/vehicles/${v.id}/deactivate`).expect(404);
      await other.c.get(`/api/v1/vehicles/${v.id}/documents`).expect(404);
      const list = await other.c.get('/api/v1/vehicles').expect(200);
      expect(list.body.items.map((x: { id: string }) => x.id)).not.toContain(v.id);
    });

    it('editing capacity after verification sends the vehicle back to review; cosmetic edits do not', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      const admin = await signInAdmin(app);

      const early = await admin.c.post(`/api/v1/admin/vehicles/${v.id}/review`, { decision: 'approve' });
      expect(early.status).toBe(409);
      expect(early.body.message).toBe('carte_grise_required');

      const doc = (await uploadPdf(c, v.id)).body;
      await admin.c.post(`/api/v1/admin/documents/${doc.id}/review`, { decision: 'approve' }).expect(200);
      await admin.c.post(`/api/v1/admin/vehicles/${v.id}/review`, { decision: 'approve' }).expect(200);

      const cosmetic = await c.patch(`/api/v1/vehicles/${v.id}`, { make: 'Isuzu' }).expect(200);
      expect(cosmetic.body.status).toBe('VERIFIED');
      const capacity = await c.patch(`/api/v1/vehicles/${v.id}`, { maxWeightKg: 9000 }).expect(200);
      expect(capacity.body.status).toBe('PENDING_VERIFICATION');
    });

    it('a truck with a trailer needs both plates and both cartes grises', async () => {
      const { c } = await carrier();
      const semi = { category: 'SEMI_TRAILER', maxWeightKg: 25000 };
      expect((await addVehicle(c, semi)).status).toBe(400); // no trailer plate
      expect((await addVehicle(c, { ...semi, trailerPlate: plate(), grossWeightKg: 20000 })).status).toBe(400); // gross below payload
      expect((await addVehicle(c, { category: 'MOTORCYCLE', maxWeightKg: 40, trailerPlate: plate() })).status).toBe(400);
      expect((await addVehicle(c, { category: 'MOTORCYCLE', maxWeightKg: 40 })).status).toBe(201);
      const res = await addVehicle(c, { ...semi, trailerPlate: plate(), grossWeightKg: 40000, bodyType: 'CURTAINSIDER' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ category: 'SEMI_TRAILER', grossWeightKg: 40000, bodyType: 'CURTAINSIDER' });
      const id = res.body.id;
      // The merged result is checked, not only the change.
      expect((await c.patch(`/api/v1/vehicles/${id}`, { trailerPlate: null }).expect(400)).body.message).toBe('trailer_plate_required');
      expect((await c.patch(`/api/v1/vehicles/${id}`, { category: 'PICKUP' }).expect(400)).body.message).toBe('trailer_not_allowed');

      const admin = await signInAdmin(app);
      const approve = () => admin.c.post(`/api/v1/admin/vehicles/${id}/review`, { decision: 'approve' });
      for (const [type, missing] of [['CARTE_GRISE', 'carte_grise_required'], ['TRAILER_CARTE_GRISE', 'trailer_carte_grise_required']] as const) {
        expect((await approve().expect(409)).body.message).toBe(missing);
        const doc = (await uploadPdf(c, id, type)).body;
        await admin.c.post(`/api/v1/admin/documents/${doc.id}/review`, { decision: 'approve' }).expect(200);
      }
      await approve().expect(200);
      // Another trailer means another check.
      expect((await c.patch(`/api/v1/vehicles/${id}`, { trailerPlate: plate() }).expect(200)).body.status).toBe('PENDING_VERIFICATION');
    });

    it('deactivated vehicles are kept but cannot be edited', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      await c.post(`/api/v1/vehicles/${v.id}/deactivate`).expect(200);
      await c.patch(`/api/v1/vehicles/${v.id}`, { make: 'X' }).expect(409);
      const list = await c.get('/api/v1/vehicles').expect(200);
      expect(list.body.items).toHaveLength(0);
      const all = await c.get('/api/v1/vehicles?includeInactive=true').expect(200);
      expect(all.body.items).toHaveLength(1);
    });

    it('the database itself refuses a vehicle with two owners', async () => {
      const { id } = await carrier();
      const company = await prisma.company.create({ data: { legalName: 'X', city: 'Fès', phone: '+212500000000', createdById: id } });
      await expect(
        prisma.vehicle.create({ data: { ownerUserId: id, companyId: company.id, category: 'PICKUP', plateNumber: `DB-${nextId()}`.slice(0, 16), maxWeightKg: 1000 } }),
      ).rejects.toThrow();
    });
  });

  describe('documents (spec tests 9 and 13)', () => {
    it('accepts a real PDF and hides storage details', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      const res = await c.upload(`/api/v1/vehicles/${v.id}/documents`, { type: 'INSURANCE', expiresOn: '2027-06-30' }, { data: PDF, name: 'Assurance.PDF' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ type: 'INSURANCE', mimeType: 'application/pdf', status: 'PENDING', expiresOn: '2027-06-30' });
      expect(res.body.storageKey).toBeUndefined();
      expect(res.body.sha256).toBeUndefined();
    });

    it.each([
      ['a text file renamed .pdf', Buffer.from('<html><script>alert(1)</script></html>'), 'x.pdf', 400, 'file_type_not_allowed'],
      ['a PNG named .pdf', PNG, 'x.pdf', 400, 'file_extension_mismatch'],
      ['an executable', Buffer.from('MZ\x90\x00binary'), 'x.exe', 400, 'file_type_not_allowed'],
    ])('rejects %s', async (_label, data, name, status, code) => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      const res = await c.upload(`/api/v1/vehicles/${v.id}/documents`, { type: 'OTHER' }, { data, name });
      expect(res.status).toBe(status);
      expect(res.body.message).toBe(code);
    });

    it('rejects a file over 10 MB, a missing file and an unknown type', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
      expect((await c.upload(`/api/v1/vehicles/${v.id}/documents`, { type: 'OTHER' }, { data: big, name: 'big.pdf' })).status).toBe(413);
      expect((await c.upload(`/api/v1/vehicles/${v.id}/documents`, { type: 'OTHER' })).status).toBe(400);
      expect((await c.upload(`/api/v1/vehicles/${v.id}/documents`, { type: 'PASSPORT' }, { data: PDF, name: 'a.pdf' })).status).toBe(400);
    });

    it('serves the file only through a short-lived signed link, with safe headers', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      const doc = (await uploadPdf(c, v.id)).body;
      const link = await c.get(`/api/v1/vehicles/${v.id}/documents/${doc.id}/url`).expect(200);
      expect(link.body.url).toMatch(/^\/api\/v1\/files\/[\w-]+\.[\w-]+$/);

      const file = await request(app.getHttpServer()).get(link.body.url).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(file.status).toBe(200);
      expect(Buffer.compare(file.body as Buffer, PDF)).toBe(0);
      expect(file.headers['content-type']).toBe('application/pdf');
      expect(file.headers['content-disposition']).toMatch(/^attachment; filename="carte-grise\.pdf"/);
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(file.headers['content-security-policy']).toContain('sandbox');
      expect(file.headers['cache-control']).toContain('no-store');

      // Tampered and expired links fail.
      const [payload, mac] = (link.body.url as string).split('/').pop()!.split('.');
      await request(app.getHttpServer()).get(`/api/v1/files/${payload}.${mac!.slice(0, -2)}xx`).expect(404);
      const storage = app.get(StorageService);
      const stored = await prisma.vehicleDocument.findUniqueOrThrow({ where: { id: doc.id } });
      const old = storage.sign({ key: stored.storageKey, mime: 'application/pdf', filename: 'x.pdf' }, Date.now() - 3_600_000);
      await request(app.getHttpServer()).get(`/api/v1/files/${old.token}`).expect(404);
      // Path traversal in a forged key is refused even with a valid signature.
      const evil = storage.sign({ key: '../../etc/passwd', mime: 'text/plain', filename: 'x' });
      await request(app.getHttpServer()).get(`/api/v1/files/${evil.token}`).expect(404);
    });

    it('protects carrier documents from other users, and lets admins in with an audit trail', async () => {
      const owner = await carrier();
      const v = (await addVehicle(owner.c)).body;
      const doc = (await uploadPdf(owner.c, v.id)).body;
      const url = `/api/v1/vehicles/${v.id}/documents/${doc.id}/url`;

      const otherCarrier = await carrier();
      await otherCarrier.c.get(url).expect(404);
      const cust = await customer();
      await cust.c.get(url).expect(404);
      await request(app.getHttpServer()).get(url).expect(401);
      // A document id from another vehicle does not leak through a vehicle the user owns.
      const mine = (await addVehicle(otherCarrier.c)).body;
      await otherCarrier.c.get(`/api/v1/vehicles/${mine.id}/documents/${doc.id}/url`).expect(404);

      const admin = await signInAdmin(app);
      await admin.c.get(url).expect(200);
      const audited = await prisma.auditLog.findMany({ where: { action: 'vehicle.document.accessed', entityId: doc.id } });
      expect(audited.map((a) => a.actorId).sort()).toEqual([admin.id].sort());
      // Admins review; they do not edit vehicles.
      await admin.c.patch(`/api/v1/vehicles/${v.id}`, { make: 'X' }).expect(403);
    });

    it('a pending document can be withdrawn (file removed); an approved one is kept', async () => {
      const { c } = await carrier();
      const v = (await addVehicle(c)).body;
      const pending = (await uploadPdf(c, v.id, 'OTHER')).body;
      const key = (await prisma.vehicleDocument.findUniqueOrThrow({ where: { id: pending.id } })).storageKey;
      const root = (app.get(StorageService) as unknown as { root: string }).root;
      expect(existsSync(join(root, key))).toBe(true);
      await c.del(`/api/v1/vehicles/${v.id}/documents/${pending.id}`).expect(204);
      expect(existsSync(join(root, key))).toBe(false);

      const approved = (await uploadPdf(c, v.id)).body;
      const admin = await signInAdmin(app);
      await admin.c.post(`/api/v1/admin/documents/${approved.id}/review`, { decision: 'approve' }).expect(200);
      await c.del(`/api/v1/vehicles/${v.id}/documents/${approved.id}`).expect(409);
    });
  });

  describe('companies', () => {
    async function companyWithOwner() {
      const owner = await customer();
      const res = await owner.c.post('/api/v1/companies', { legalName: 'Trans Atlas SARL', city: 'Casablanca', phone: '0522 00 00 00' }).expect(201);
      return { owner, company: res.body as { id: string } };
    }

    it('creating a company makes the creator OWNER and grants the COMPANY role', async () => {
      const { owner, company } = await companyWithOwner();
      const me = await owner.c.get('/api/v1/auth/me').expect(200);
      expect(me.body.roles).toEqual(expect.arrayContaining(['CUSTOMER', 'COMPANY']));
      const mine = await owner.c.get('/api/v1/companies/mine').expect(200);
      expect(mine.body).toEqual([expect.objectContaining({ id: company.id, myRole: 'OWNER', status: 'PENDING' })]);
    });

    it('rejects a duplicate ICE', async () => {
      const ice = String(100_000_000_000_000 + Number(nextId())).slice(0, 15);
      const a = await customer();
      await a.c.post('/api/v1/companies', { legalName: 'A', city: 'Tanger', phone: '0539000000', ice }).expect(201);
      const b = await customer();
      const dup = await b.c.post('/api/v1/companies', { legalName: 'B', city: 'Tanger', phone: '0539000001', ice });
      expect(dup.status).toBe(409);
    });

    it('an invited driver sees nothing until accepting, then sees vehicles but not documents', async () => {
      const { owner, company } = await companyWithOwner();
      const v = (await addVehicle(owner.c, { companyId: company.id })).body;
      expect(v.companyId).toBe(company.id);
      const doc = (await uploadPdf(owner.c, v.id)).body;

      const driver = await signUp(app);
      const invite = await owner.c.post(`/api/v1/companies/${company.id}/members`, { identifier: driver.phone, role: 'DRIVER' }).expect(201);
      expect(invite.body.status).toBe('INVITED');
      await owner.c.post(`/api/v1/companies/${company.id}/members`, { identifier: driver.phone, role: 'DRIVER' }).expect(409);

      await driver.c.get(`/api/v1/companies/${company.id}`).expect(404);
      await driver.c.get(`/api/v1/vehicles/${v.id}`).expect(404);

      const invitations = await driver.c.get('/api/v1/me/invitations').expect(200);
      expect(invitations.body).toHaveLength(1);
      await driver.c.post(`/api/v1/me/invitations/${invitations.body[0].id}/accept`).expect(200);

      await driver.c.get(`/api/v1/companies/${company.id}`).expect(200);
      await driver.c.get(`/api/v1/vehicles/${v.id}`).expect(200);
      await driver.c.patch(`/api/v1/vehicles/${v.id}`, { make: 'X' }).expect(403);
      await driver.c.get(`/api/v1/vehicles/${v.id}/documents/${doc.id}/url`).expect(403);
      await driver.c.post(`/api/v1/companies/${company.id}/members`, { identifier: '0600000000', role: 'DRIVER' }).expect(403);

      // Assign, then remove: the vehicle is unassigned in the same step.
      await owner.c.put(`/api/v1/vehicles/${v.id}/driver`, { driverUserId: driver.id }).expect(200);
      const members = await owner.c.get(`/api/v1/companies/${company.id}/members`).expect(200);
      expect(JSON.stringify(members.body)).not.toMatch(/phone|email/);
      const driverMember = members.body.find((m: { user: { id: string } }) => m.user.id === driver.id);
      await owner.c.del(`/api/v1/companies/${company.id}/members/${driverMember.id}`).expect(204);
      expect((await prisma.vehicle.findUniqueOrThrow({ where: { id: v.id } })).assignedDriverId).toBeNull();
      await driver.c.get(`/api/v1/vehicles/${v.id}`).expect(404);
    });

    it('only an active DRIVER of the company can be assigned; personal vehicles have no driver', async () => {
      const { owner, company } = await companyWithOwner();
      const v = (await addVehicle(owner.c, { companyId: company.id })).body;
      const stranger = await signUp(app);
      await owner.c.put(`/api/v1/vehicles/${v.id}/driver`, { driverUserId: stranger.id }).expect(400);

      const solo = await carrier();
      const personal = (await addVehicle(solo.c)).body;
      await solo.c.put(`/api/v1/vehicles/${personal.id}/driver`, { driverUserId: solo.id }).expect(400);
    });

    it('cannot add vehicles to, or read, a company you are not in', async () => {
      const { company } = await companyWithOwner();
      const outsider = await carrier();
      expect((await addVehicle(outsider.c, { companyId: company.id })).status).toBe(404);
      await outsider.c.get(`/api/v1/companies/${company.id}`).expect(404);
      await outsider.c.get(`/api/v1/companies/${company.id}/members`).expect(404);
    });

    it('managers cannot invite managers or remove the owner; declined invitations can be re-sent', async () => {
      const { owner, company } = await companyWithOwner();
      const manager = await signUp(app);
      await owner.c.post(`/api/v1/companies/${company.id}/members`, { identifier: manager.phone, role: 'MANAGER' }).expect(201);
      const inv = (await manager.c.get('/api/v1/me/invitations')).body[0];
      await manager.c.post(`/api/v1/me/invitations/${inv.id}/accept`).expect(200);

      const other = await signUp(app);
      await manager.c.post(`/api/v1/companies/${company.id}/members`, { identifier: other.phone, role: 'MANAGER' }).expect(403);
      await owner.c.post(`/api/v1/companies/${company.id}/members`, { identifier: other.phone, role: 'OWNER' }).expect(400);

      const members = (await owner.c.get(`/api/v1/companies/${company.id}/members`)).body;
      const ownerRow = members.find((m: { role: string }) => m.role === 'OWNER');
      await manager.c.del(`/api/v1/companies/${company.id}/members/${ownerRow.id}`).expect(403);

      await manager.c.post(`/api/v1/companies/${company.id}/members`, { identifier: other.phone, role: 'DRIVER' }).expect(201);
      const otherInv = (await other.c.get('/api/v1/me/invitations')).body[0];
      await other.c.post(`/api/v1/me/invitations/${otherInv.id}/decline`).expect(200);
      await other.c.post(`/api/v1/me/invitations/${otherInv.id}/accept`).expect(404);
      await manager.c.post(`/api/v1/companies/${company.id}/members`, { identifier: other.phone, role: 'DRIVER' }).expect(201);
    });

    it('company papers: managers only, never drivers or outsiders; verification needs the commercial register', async () => {
      const { owner, company } = await companyWithOwner();
      const base = `/api/v1/companies/${company.id}/documents`;
      const doc = (await owner.c.upload(base, { type: 'COMMERCIAL_REGISTER' }, { data: PDF, name: 'rc.pdf' }).expect(201)).body;
      await owner.c.upload(base, { type: 'DRIVING_LICENSE' }, { data: PDF, name: 'x.pdf' }).expect(400); // carrier-only type

      const driver = await signUp(app);
      await owner.c.post(`/api/v1/companies/${company.id}/members`, { identifier: driver.phone, role: 'DRIVER' }).expect(201);
      const inv = (await driver.c.get('/api/v1/me/invitations')).body[0];
      await driver.c.post(`/api/v1/me/invitations/${inv.id}/accept`).expect(200);
      await driver.c.get(base).expect(403);
      await driver.c.get(`${base}/${doc.id}/url`).expect(403);
      const outsider = await customer();
      await outsider.c.get(`${base}/${doc.id}/url`).expect(404);

      const admin = await signInAdmin(app);
      const early = await admin.c.post(`/api/v1/admin/companies/${company.id}/review`, { decision: 'approve' });
      expect(early.body.message).toBe('commercial_register_required');
      await admin.c.get(`/api/v1/admin/account-documents/${doc.id}/url`).expect(200);
      await admin.c.post(`/api/v1/admin/account-documents/${doc.id}/review`, { decision: 'approve' }).expect(200);
      await admin.c.post(`/api/v1/admin/companies/${company.id}/review`, { decision: 'approve' }).expect(200);
      await owner.c.del(`${base}/${doc.id}`).expect(409); // approved papers are kept
    });

    it('carrier papers are private to the carrier', async () => {
      const a = await carrier();
      const doc = (await a.c.upload('/api/v1/carrier/documents', { type: 'PROFESSIONAL_CARD' }, { data: PDF, name: 'carte.pdf' }).expect(201)).body;
      expect(doc.storageKey).toBeUndefined();
      const b = await carrier();
      await b.c.get(`/api/v1/carrier/documents/${doc.id}/url`).expect(404);
      expect((await b.c.get('/api/v1/carrier/documents').expect(200)).body).toHaveLength(0);
      const cust = await customer();
      await cust.c.get('/api/v1/carrier/documents').expect(403);
      await a.c.get(`/api/v1/carrier/documents/${doc.id}/url`).expect(200);
      await a.c.del(`/api/v1/carrier/documents/${doc.id}`).expect(204);
    });

    it('company verification is admin-only and audited', async () => {
      const { owner, company } = await companyWithOwner();
      await owner.c.post(`/api/v1/admin/companies/${company.id}/review`, { decision: 'approve' }).expect(403);
      const admin = await signInAdmin(app);
      const res = await admin.c.post(`/api/v1/admin/companies/${company.id}/review`, { decision: 'reject', reason: 'ICE manquant' }).expect(200);
      expect(res.body).toMatchObject({ status: 'REJECTED', rejectionReason: 'ICE manquant' });
      expect(await prisma.auditLog.count({ where: { action: 'admin.company.reviewed', entityId: company.id } })).toBe(1);
    });
  });
});
