import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from '../config/env';
import { detectFileType, extensionMatches } from './file-type';
import { StorageService } from './storage.service';

describe('detectFileType', () => {
  it('recognises allowed types by content', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7 ...'))?.mime).toBe('application/pdf');
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.mime).toBe('image/png');
    expect(detectFileType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))?.mime).toBe('image/webp');
  });

  it('refuses everything else', () => {
    for (const b of ['<svg onload=alert(1)>', '<html>', 'MZ\x90', 'PK\x03\x04', '']) expect(detectFileType(Buffer.from(b))).toBeNull();
  });

  it('requires the extension to agree with the content', () => {
    const pdf = detectFileType(Buffer.from('%PDF-'))!;
    expect(extensionMatches('Scan.PDF', pdf)).toBe(true);
    expect(extensionMatches('scan.pdf.exe', pdf)).toBe(false);
    expect(extensionMatches('scan', pdf)).toBe(false);
  });
});

describe('StorageService signed links', () => {
  const env = loadEnv({
    DATABASE_URL: 'postgres://x',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    STORAGE_SIGNING_SECRET: 's'.repeat(32),
    STORAGE_DIR: mkdtempSync(join(tmpdir(), 'ac-store-')),
    SIGNED_URL_TTL_SECONDS: '60',
  });
  const storage = new StorageService(env);
  const file = { key: 'vehicle-docs/0190a000-0000-7000-8000-000000000000.pdf', mime: 'application/pdf', filename: 'x.pdf' };

  it('round-trips and expires', () => {
    const { token } = storage.sign(file, 1_000_000);
    expect(storage.verify(token, 1_000_000)).toEqual(file);
    expect(storage.verify(token, 1_000_000 + 61_000)).toBeNull();
  });

  it('rejects tampering and tokens signed with another secret', () => {
    const { token } = storage.sign(file);
    const [payload, mac] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ k: 'vehicle-docs/other.pdf', m: 'text/html', f: 'x', exp: 9e9 })).toString('base64url');
    expect(storage.verify(`${forged}.${mac}`)).toBeNull();
    expect(storage.verify(`${payload}.`)).toBeNull();
    expect(storage.verify(`${token}.extra`)).toBeNull();
    const other = new StorageService({ ...env, STORAGE_SIGNING_SECRET: 't'.repeat(32) });
    expect(storage.verify(other.sign(file).token)).toBeNull();
  });

  it('stores under a random key and refuses keys that escape the root', async () => {
    const a = await storage.put('vehicle-docs', 'pdf', Buffer.from('%PDF-a'));
    const b = await storage.put('vehicle-docs', 'pdf', Buffer.from('%PDF-a'));
    expect(a.key).not.toBe(b.key);
    expect(a.sha256).toBe(b.sha256);
    await expect(storage.open('../../etc/passwd')).rejects.toThrow('Invalid storage key');
    await expect(storage.delete('vehicle-docs/../../x.pdf')).rejects.toThrow('Invalid storage key');
  });
});
