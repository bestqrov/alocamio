import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../config/env';

const KEY_PATTERN = /^[a-z][a-z-]{1,30}\/[0-9a-f-]{36}\.[a-z0-9]{3,4}$/;

export interface SignedFile {
  key: string;
  mime: string;
  /** Suggested download name, e.g. "carte-grise.pdf". */
  filename: string;
}

/**
 * Private object storage. MVP driver: local disk outside the web root.
 * The interface (put/read/delete + signed URLs) matches what an S3-compatible driver will offer in Phase 3.
 */
@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.root = isAbsolute(env.STORAGE_DIR) ? env.STORAGE_DIR : resolve(process.cwd(), env.STORAGE_DIR);
  }

  /** Stores bytes under a random, unguessable key. Returns the key and a SHA-256 of the content. */
  async put(prefix: string, ext: string, data: Buffer): Promise<{ key: string; sha256: string }> {
    const key = `${prefix}/${randomUUID()}.${ext}`;
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    // 0o600: readable only by the API's OS user. `wx` never overwrites.
    await writeFile(path, data, { mode: 0o600, flag: 'wx' });
    return { key, sha256: createHash('sha256').update(data).digest('hex') };
  }

  async open(key: string): Promise<{ stream: Readable; size: number }> {
    const path = this.pathFor(key);
    const info = await stat(path);
    return { stream: createReadStream(path), size: info.size };
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  /** Short-lived, tamper-proof link token. Whoever holds it can download the file until it expires. */
  sign(file: SignedFile, now = Date.now()): { token: string; expiresAt: Date } {
    const exp = Math.floor(now / 1000) + this.env.SIGNED_URL_TTL_SECONDS;
    const payload = Buffer.from(JSON.stringify({ k: file.key, m: file.mime, f: file.filename, exp })).toString('base64url');
    return { token: `${payload}.${this.mac(payload)}`, expiresAt: new Date(exp * 1000) };
  }

  verify(token: string, now = Date.now()): SignedFile | null {
    const [payload, mac, extra] = token.split('.');
    if (!payload || !mac || extra !== undefined) return null;
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { k: string; m: string; f: string; exp: number };
      if (typeof data.exp !== 'number' || data.exp * 1000 < now || !KEY_PATTERN.test(data.k)) return null;
      return { key: data.k, mime: data.m, filename: data.f };
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.env.STORAGE_SIGNING_SECRET).update(payload).digest('base64url');
  }

  /** Resolves a key to a path, refusing anything that could escape the storage root. */
  private pathFor(key: string): string {
    if (!KEY_PATTERN.test(key)) throw new Error('Invalid storage key');
    const path = resolve(this.root, key);
    if (!path.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return path;
  }
}
