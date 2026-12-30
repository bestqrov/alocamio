import { z } from 'zod';

/**
 * Push services of the browsers we support. The server sends requests to the address a browser gives it, so only
 * these are accepted: otherwise anyone could make the server call an address of their choice.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^(.+\.)?notify\.windows\.com$/];

export function isPushEndpoint(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

const base64url = (min: number, max: number) => z.string().min(min).max(max).regex(/^[A-Za-z0-9_-]+=*$/);
const endpoint = z.string().max(1000).refine(isPushEndpoint, { message: 'push_endpoint_not_supported' });

export const pushSubscribeSchema = z
  .object({ endpoint, keys: z.object({ p256dh: base64url(80, 100), auth: base64url(20, 30) }).strict(), locale: z.enum(['ar', 'fr']).default('ar') })
  .strict();
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().max(1000) }).strict();
