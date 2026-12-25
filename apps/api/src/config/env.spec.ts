import { loadEnv } from './env';

const base = { DATABASE_URL: 'postgres://x', JWT_ACCESS_SECRET: 'a'.repeat(32), STORAGE_SIGNING_SECRET: 's'.repeat(32) };

describe('loadEnv', () => {
  it('fails fast on a missing or weak secret', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', STORAGE_SIGNING_SECRET: 's'.repeat(32) })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({ ...base, STORAGE_SIGNING_SECRET: base.JWT_ACCESS_SECRET })).toThrow(/must differ/);
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('uses secure cookies and hides Swagger in production by default', () => {
    const env = loadEnv({ ...base, NODE_ENV: 'production', MFA_ENCRYPTION_KEY: 'm'.repeat(32) });
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.ENABLE_SWAGGER).toBe(false);
    expect(env.ADMIN_MFA_REQUIRED).toBe(true);
  });

  it('parses the CORS allow-list', () => {
    expect(loadEnv({ ...base, CORS_ORIGINS: 'https://a.ma, https://b.ma' }).CORS_ORIGINS).toEqual(['https://a.ma', 'https://b.ma']);
  });

  it('requires an MFA key in production only', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/MFA_ENCRYPTION_KEY/);
    expect(loadEnv(base).ADMIN_MFA_REQUIRED).toBe(false);
  });

  it('treats empty values as unset and checks S3 settings', () => {
    const env = loadEnv({ ...base, S3_ENDPOINT: '', STT_URL: '', LOG_LEVEL: '' });
    expect(env.S3_ENDPOINT).toBeUndefined();
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(() => loadEnv({ ...base, STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://s3.example.com', S3_BUCKET: '' })).toThrow(/S3_BUCKET/);
  });
});
