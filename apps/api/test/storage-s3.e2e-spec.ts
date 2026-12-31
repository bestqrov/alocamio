import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import { moroccoToday } from '@alocamio/shared';
import { signV4 } from '../src/storage/s3';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildApp, signUp } from './helpers';

const CREDS = { region: 'us-east-1', accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key-0123456789' };
const inDays = (n: number) => new Date(Date.parse(`${moroccoToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** An in-memory S3 stand-in that re-computes every request's SigV4 signature and refuses anything that does not match. */
function fakeS3() {
  const objects = new Map<string, Buffer>();
  const rejected: string[] = [];
  const verify = (req: IncomingMessage, body: Buffer): boolean => {
    const auth = String(req.headers.authorization ?? '');
    const signed = /SignedHeaders=([^,]+)/.exec(auth)?.[1]?.split(';') ?? [];
    const headers = Object.fromEntries(signed.filter((h) => !['host', 'x-amz-date', 'x-amz-content-sha256'].includes(h)).map((h) => [h, String(req.headers[h])]));
    const payloadHash = String(req.headers['x-amz-content-sha256']);
    if (payloadHash !== createHash('sha256').update(body).digest('hex')) return false;
    const d = String(req.headers['x-amz-date']);
    const now = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z`);
    const expected = signV4(CREDS, { method: req.method!, url: new URL(`http://${req.headers.host}${req.url}`), headers, payloadHash, now });
    return expected.authorization === auth;
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (!verify(req, body)) {
        rejected.push(`${req.method} ${req.url}`);
        res.writeHead(403).end();
        return;
      }
      const key = req.url!;
      if (req.method === 'PUT') {
        if (objects.has(key) && req.headers['if-none-match'] === '*') return void res.writeHead(412).end();
        objects.set(key, body);
        return void res.writeHead(200).end();
      }
      if (req.method === 'GET') {
        const o = objects.get(key);
        if (!o) return void res.writeHead(404).end();
        return void res.writeHead(200, { 'content-length': String(o.length) }).end(o);
      }
      if (req.method === 'DELETE') {
        objects.delete(key);
        return void res.writeHead(204).end();
      }
      res.writeHead(405).end();
    });
  });
  return { server, objects, rejected };
}

describe('Phase 8 — S3-compatible storage (integration)', () => {
  let app: NestExpressApplication;
  let s3: ReturnType<typeof fakeS3>;
  let prisma: PrismaService;

  beforeAll(async () => {
    s3 = fakeS3();
    await new Promise<void>((r) => s3.server.listen(0, '127.0.0.1', r));
    const port = (s3.server.address() as AddressInfo).port;
    app = await buildApp({
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: `http://127.0.0.1:${port}`,
      S3_BUCKET: 'alocamio-private',
      S3_REGION: CREDS.region,
      S3_ACCESS_KEY_ID: CREDS.accessKeyId,
      S3_SECRET_ACCESS_KEY: CREDS.secretAccessKey,
    });
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    await new Promise((r) => s3.server.close(r));
  });

  it('stores, serves through signed links, and deletes request photos in the bucket', async () => {
    const cities = await prisma.city.findMany({ where: { slug: { in: ['casablanca', 'rabat'] } } });
    const { c } = await signUp(app);
    const r = await c
      .post('/api/v1/requests', {
        pickupCityId: cities.find((x) => x.slug === 'casablanca')!.id,
        dropoffCityId: cities.find((x) => x.slug === 'rabat')!.id,
        pickupDate: inDays(2),
        items: [{ category: 'PARCELS', description: 'Cartons', quantity: 3, quantityUnit: 'BOX', weightKg: 60, lengthCm: 60, widthCm: 50, heightCm: 40 }],
      })
      .expect(201);
    const jpeg = await sharp({ create: { width: 80, height: 60, channels: 3, background: '#3a6' } }).jpeg().toBuffer();
    const up = await c.upload(`/api/v1/requests/${r.body.id}/media`, {}, { data: jpeg, name: 'p.jpg' }).expect(201);
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: up.body.id } });
    expect(s3.objects.has(`/alocamio-private/${asset.storageKey}`)).toBe(true);
    expect(s3.objects.has(`/alocamio-private/${asset.thumbKey}`)).toBe(true);

    const detail = await c.get(`/api/v1/requests/${r.body.id}`).expect(200);
    const served = await c.get(detail.body.media[0].url).expect(200).expect('content-type', /image\/webp/);
    expect(Buffer.compare(served.body as Buffer, s3.objects.get(`/alocamio-private/${asset.storageKey}`)!)).toBe(0);

    await c.del(`/api/v1/requests/${r.body.id}/media/${up.body.id}`).expect(204);
    expect(s3.objects.has(`/alocamio-private/${asset.storageKey}`)).toBe(false);
    expect(s3.rejected).toEqual([]);
  });
});
