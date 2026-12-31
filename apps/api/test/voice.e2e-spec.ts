import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';
import { VoiceService } from '../src/voice/voice.service';
import { buildApp, nextId, signUp } from './helpers';

const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plate = () => `${nextId().slice(0, 5)}-ب-${Math.floor(Math.random() * 80) + 1}`;

function oggPage(granule: bigint, payload: Buffer) {
  const h = Buffer.alloc(27);
  h.write('OggS', 0, 'latin1');
  h.writeBigInt64LE(granule, 6);
  h[26] = 1;
  return Buffer.concat([h, Buffer.from([payload.length]), payload]);
}
/** A tiny, structurally valid Ogg Opus file of `seconds` length. */
function ogg(seconds: number) {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  return Buffer.concat([oggPage(0n, head), oggPage(BigInt(seconds * 48_000), Buffer.alloc(100, 9))]);
}

describe('Phase 6 — voice notes (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let stt: Server;
  let sttText = '';
  let sttCalls = 0;
  const city: Record<string, number> = {};

  beforeAll(async () => {
    // Stand-in for an OpenAI-compatible /audio/transcriptions endpoint.
    stt = createServer((req, res) => {
      sttCalls++;
      req.resume();
      req.on('end', () => {
        if (req.headers.authorization !== 'Bearer test-stt-key' || !String(req.headers['content-type']).startsWith('multipart/form-data')) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text: sttText }));
      });
    });
    await new Promise<void>((r) => stt.listen(0, '127.0.0.1', r));
    const port = (stt.address() as AddressInfo).port;
    app = await buildApp({
      STT_PROVIDER: 'openai_compatible',
      STT_URL: `http://127.0.0.1:${port}/v1/audio/transcriptions`,
      STT_API_KEY: 'test-stt-key',
      VOICE_AUDIO_RETENTION_HOURS: '24',
      VOICE_NOTE_RETENTION_DAYS: '30',
    });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    for (const c of await prisma.city.findMany()) city[c.slug] = c.id;
  });

  afterAll(async () => {
    await app.close();
    await new Promise((r) => stt.close(r));
  });

  const audioExists = async (noteId: string) => {
    const n = await prisma.voiceNote.findUniqueOrThrow({ where: { id: noteId } });
    if (!n.audioKey) return false;
    try {
      const { stream } = await storage.open(n.audioKey);
      stream.destroy();
      return true;
    } catch {
      return false;
    }
  };

  it('refuses audio without consent, without a file, or that is not audio', async () => {
    const { c } = await signUp(app);
    const file = { data: ogg(5), name: 'note.ogg' };
    await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST' }, file).expect(400);
    await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'false' }, file).expect(400);
    await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }).expect(400);
    const bad = await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }, { data: Buffer.from('<svg onload=alert(1)>'), name: 'x.ogg' }).expect(400);
    expect(bad.body.message).toBe('audio_type_not_allowed');
    await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }, { data: ogg(400), name: 'long.ogg' }).expect(400);
  });

  it('spec test 2: a Darija voice request, a city correction, and no publication without confirmation', async () => {
    const customer = await signUp(app);
    const other = await signUp(app);
    // The provider mis-hears the destination ("فاس" instead of "مكناس").
    sttText = 'بغيت نصيفط طن ديال الأثاث من كازا لفاس غدا';
    const up = await customer.c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }, { data: ogg(9), name: 'note.ogg' }).expect(201);
    const note = up.body;
    expect(note).toMatchObject({ status: 'PENDING', transcriptSource: 'STT', hasAudio: true, durationSec: 9, sttAvailable: true });
    expect(note.extraction.pickupCity).toEqual({ value: 'casablanca', confidence: 'high' });
    expect(note.extraction.dropoffCity).toEqual({ value: 'fes', confidence: 'high' });
    expect(note.extraction.weightKg).toEqual({ value: 1000, confidence: 'low' }); // "طن" with no number: a suggestion to confirm
    expect(note.extraction.cargoCategories).toContain('FURNITURE');
    expect(await audioExists(note.id)).toBe(true);

    // Only the owner can see the note or replay the audio.
    await other.c.get(`/api/v1/voice/notes/${note.id}`).expect(404);
    await other.c.get(`/api/v1/voice/notes/${note.id}/audio`).expect(404);
    await other.c.post(`/api/v1/voice/notes/${note.id}/confirm-request`, { confirmed: true, draft: {} }).expect(404);
    const replay = await customer.c.get(`/api/v1/voice/notes/${note.id}/audio`).expect(200);
    await customer.c.get(replay.body.url).expect(200).expect('content-type', /audio\/ogg/);

    // The user corrects the text; extraction is redone on the server.
    const edited = await customer.c.patch(`/api/v1/voice/notes/${note.id}`, { transcript: 'بغيت نصيفط طن ديال الأثاث من كازا لمكناس غدا' }).expect(200);
    expect(edited.body.transcriptSource).toBe('EDITED');
    expect(edited.body.extraction.dropoffCity.value).toBe('meknes');

    // Nothing happens without an explicit confirmation.
    await customer.c.post(`/api/v1/voice/notes/${note.id}/confirm-request`, { draft: {} }).expect(400);
    await customer.c.post(`/api/v1/voice/notes/${note.id}/confirm-request`, { confirmed: false, draft: {} }).expect(400);
    expect(await prisma.transportRequest.count({ where: { customerId: customer.id } })).toBe(0);

    const draft = {
      pickupCityId: city.casablanca,
      dropoffCityId: city.meknes,
      pickupDate: inDays(1),
      items: [{ category: 'FURNITURE', description: 'Meubles', quantity: 1, quantityUnit: 'PIECE', weightKg: 1000, lengthCm: 60, widthCm: 50, heightCm: 40 }],
    };
    const created = await customer.c.post(`/api/v1/voice/notes/${note.id}/confirm-request`, { confirmed: true, draft }).expect(201);
    expect(created.body.status).toBe('DRAFT');
    expect(created.body.dropoffCity.slug).toBe('meknes');

    // Confirmed once; the raw audio is gone right away.
    await customer.c.post(`/api/v1/voice/notes/${note.id}/confirm-request`, { confirmed: true, draft }).expect(409);
    const after = await customer.c.get(`/api/v1/voice/notes/${note.id}`).expect(200);
    expect(after.body).toMatchObject({ status: 'CONFIRMED', hasAudio: false, requestId: created.body.id });
    expect(await audioExists(note.id)).toBe(false);
    await customer.c.get(`/api/v1/voice/notes/${note.id}/audio`).expect(404);

    // Still a draft until the user publishes it in a separate, confirmed step.
    const r = await prisma.transportRequest.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(r.status).toBe('DRAFT');
    expect(r.publishedAt).toBeNull();
    await customer.c.post(`/api/v1/requests/${r.id}/publish`, { confirmed: true }).expect(200);
  });

  it('typing is always possible, with no audio stored, and STT failure falls back to typing', async () => {
    const { c } = await signUp(app);
    const typed = await c.post('/api/v1/voice/notes/text', { purpose: 'REQUEST', transcript: 'de Rabat à Tanger demain, 300 kg de cartons' }).expect(201);
    expect(typed.body).toMatchObject({ hasAudio: false, transcriptSource: 'TYPED' });
    expect(typed.body.extraction.pickupCity.value).toBe('rabat');
    expect(typed.body.extraction.dropoffCity.value).toBe('tanger');

    sttText = ''; // provider returns nothing usable
    const up = await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }, { data: ogg(3), name: 'n.ogg' }).expect(201);
    expect(up.body).toMatchObject({ transcript: null, extraction: null, hasAudio: true });
  });

  it('never guesses unclear values: they are reported for the user to fill in', async () => {
    const { c } = await signUp(app);
    const n = await c.post('/api/v1/voice/notes/text', { purpose: 'REQUEST', transcript: 'بغيت نصيفط شي سلعة غدا ولا بعد غدا' }).expect(201);
    expect(n.body.extraction.pickupCity).toBeNull();
    expect(n.body.extraction.date).toBeNull();
    expect(n.body.extraction.unclear).toEqual(expect.arrayContaining(['no_city_found', 'several_dates']));
  });

  it('roles: requests are for customers, trips for carriers; a confirmed trip uses the vehicle the carrier chose', async () => {
    const customer = await signUp(app);
    await customer.c.post('/api/v1/voice/notes/text', { purpose: 'TRIP', transcript: 'راجع خاوي من أكادير لكازا' }).expect(403);

    const carrier = await signUp(app, { role: 'CARRIER' });
    await carrier.c.post('/api/v1/voice/notes/text', { purpose: 'REQUEST', transcript: 'x' }).expect(403);
    await carrier.c.put('/api/v1/carrier/profile', { baseCity: 'Agadir', displayName: `Voix ${nextId().slice(0, 4)}` }).expect(200);
    const v = await carrier.c.post('/api/v1/vehicles', { category: 'TRUCK', plateNumber: plate(), maxWeightKg: 8000, bodyType: 'BOX', cargoLengthCm: 600, cargoWidthCm: 230, cargoHeightCm: 230 }).expect(201);
    await prisma.carrierProfile.update({ where: { userId: carrier.id }, data: { status: 'VERIFIED' } });
    await prisma.vehicle.update({ where: { id: v.body.id }, data: { status: 'VERIFIED' } });

    const n = await carrier.c.post('/api/v1/voice/notes/text', { purpose: 'TRIP', transcript: 'ana raje3 khawi mn agadir l casa ghda' }).expect(201);
    expect(n.body.extraction).toMatchObject({ intent: { value: 'trip' }, isReturn: true, pickupCity: { value: 'agadir' }, dropoffCity: { value: 'casablanca' } });
    await carrier.c.post(`/api/v1/voice/notes/${n.body.id}/confirm-request`, { confirmed: true, draft: {} }).expect(400);
    const trip = await carrier.c
      .post(`/api/v1/voice/notes/${n.body.id}/confirm-trip`, {
        confirmed: true,
        trip: { vehicleId: v.body.id, originCityId: city.agadir, destinationCityId: city.casablanca, departureDate: inDays(1), capacityKg: 6000, isReturn: true },
      })
      .expect(201);
    expect(trip.body).toMatchObject({ status: 'OPEN', isReturn: true });
    expect((await prisma.voiceNote.findUniqueOrThrow({ where: { id: n.body.id } })).tripId).toBe(trip.body.id);
  });

  it('discard deletes the note and its audio', async () => {
    const { c } = await signUp(app);
    sttText = 'من سلا للرباط';
    const up = await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }, { data: ogg(4), name: 'n.ogg' }).expect(201);
    const key = (await prisma.voiceNote.findUniqueOrThrow({ where: { id: up.body.id } })).audioKey!;
    await c.del(`/api/v1/voice/notes/${up.body.id}`).expect(204);
    await c.get(`/api/v1/voice/notes/${up.body.id}`).expect(404);
    await expect(storage.open(key)).rejects.toThrow();
  });

  it('retention: raw audio is deleted after the retention window, stale unconfirmed notes after N days', async () => {
    const { c, id } = await signUp(app);
    sttText = 'من فاس لوجدة';
    const up = await c.upload('/api/v1/voice/notes', { purpose: 'REQUEST', consent: 'true' }, { data: ogg(4), name: 'n.ogg' }).expect(201);
    const old = await c.post('/api/v1/voice/notes/text', { purpose: 'REQUEST', transcript: 'من فاس لوجدة' }).expect(201);
    await prisma.voiceNote.update({ where: { id: up.body.id }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    await prisma.voiceNote.update({ where: { id: old.body.id }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000) } });

    const res = await app.get(VoiceService).sweep();
    expect(res.audioDeleted).toBeGreaterThanOrEqual(1);
    const kept = await prisma.voiceNote.findUniqueOrThrow({ where: { id: up.body.id } });
    expect(kept.audioKey).toBeNull();
    expect(kept.audioDeletedAt).not.toBeNull();
    expect(kept.transcript).toBe('من فاس لوجدة');
    expect(await prisma.voiceNote.findUnique({ where: { id: old.body.id } })).toBeNull();
    expect(await prisma.voiceNote.count({ where: { userId: id } })).toBe(1);
    expect(sttCalls).toBeGreaterThan(0);
  });
});
