import { loadEnv } from './env';

const base = { DATABASE_URL: 'postgres://x', JWT_ACCESS_SECRET: 'a'.repeat(32), STORAGE_SIGNING_SECRET: 's'.repeat(32) };

describe('loadEnv', () => {
  it('fails fast on a missing or weak secret', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', STORAGE_SIGNING_SECRET: 's'.repeat(32) })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({ ...base, STORAGE_SIGNING_SECRET: base.JWT_ACCESS_SECRET })).toThrow(/must differ/);
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('uses secure cookies and hides Swagger in production by default', () => {
    const env = loadEnv({ ...base, NODE_ENV: 'production' });
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.ENABLE_SWAGGER).toBe(false);
  });

  it('parses the CORS allow-list', () => {
    expect(loadEnv({ ...base, CORS_ORIGINS: 'https://a.ma, https://b.ma' }).CORS_ORIGINS).toEqual(['https://a.ma', 'https://b.ma']);
  });
});
