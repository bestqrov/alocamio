import { createHash, createHmac } from 'node:crypto';
import { Readable } from 'node:stream';

/** Minimal S3-compatible client (PUT / GET / DELETE object) with AWS Signature V4. Works with AWS S3, MinIO, R2. */
export interface S3Config {
  endpoint: string; // e.g. https://s3.eu-west-3.amazonaws.com or http://minio:9000
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** http://host/bucket/key instead of http://bucket.host/key (MinIO and most self-hosted servers). */
  forcePathStyle: boolean;
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
/** RFC 3986 encoding as S3 expects (slashes kept in paths). */
const encodePath = (p: string) => p.split('/').map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');

export interface SignInput {
  method: string;
  url: URL;
  headers: Record<string, string>;
  payloadHash: string;
  now: Date;
}

/** Returns the headers to send, including Authorization. Exported for the signature test vector. */
export function signV4(cfg: Pick<S3Config, 'region' | 'accessKeyId' | 'secretAccessKey'>, input: SignInput): Record<string, string> {
  const amzDate = input.now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...input.headers, host: input.url.host, 'x-amz-date': amzDate, 'x-amz-content-sha256': input.payloadHash };
  const names = Object.keys(headers)
    .map((h) => h.toLowerCase())
    .sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]));
  const query = [...input.url.searchParams.entries()]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonical = [input.method, encodePath(decodeURIComponent(input.url.pathname)), query, names.map((n) => `${n}:${lower[n]}\n`).join(''), names.join(';'), input.payloadHash].join('\n');
  const scope = `${day}/${cfg.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, day), cfg.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
  };
}

export class S3Client {
  constructor(private readonly cfg: S3Config) {}

  private url(key: string): URL {
    const base = new URL(this.cfg.endpoint);
    if (this.cfg.forcePathStyle) return new URL(`${base.origin}/${this.cfg.bucket}/${key}`);
    return new URL(`${base.protocol}//${this.cfg.bucket}.${base.host}/${key}`);
  }

  private async send(method: 'PUT' | 'GET' | 'DELETE', key: string, body?: Buffer, extra: Record<string, string> = {}): Promise<Response> {
    const url = this.url(key);
    const payloadHash = sha256(body ?? '');
    const headers = signV4(this.cfg, { method, url, headers: extra, payloadHash, now: new Date() });
    delete headers.host; // set by fetch
    return fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(30_000) });
  }

  async put(key: string, data: Buffer, contentType = 'application/octet-stream'): Promise<void> {
    // If-None-Match: never overwrite an object (keys are random, so a collision is a bug).
    const res = await this.send('PUT', key, data, { 'content-type': contentType, 'if-none-match': '*' });
    if (!res.ok) throw new Error(`S3 PUT failed: ${res.status}`);
  }

  async get(key: string): Promise<{ stream: Readable; size: number }> {
    const res = await this.send('GET', key);
    if (res.status === 404) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
    if (!res.ok || !res.body) throw new Error(`S3 GET failed: ${res.status}`);
    return { stream: Readable.fromWeb(res.body as never), size: Number(res.headers.get('content-length') ?? 0) };
  }

  async delete(key: string): Promise<void> {
    const res = await this.send('DELETE', key);
    if (!res.ok && res.status !== 404) throw new Error(`S3 DELETE failed: ${res.status}`);
  }
}
