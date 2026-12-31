import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** Comma-separated list of allowed browser origins. */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  /** Secure cookies; defaults to true outside development/test. */
  COOKIE_SECURE: bool.optional(),
  /** Number of reverse-proxy hops to trust for client IPs (Coolify/Traefik = 1). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ENABLE_SWAGGER: bool.optional(),
  /** Requests per minute per IP on sign-in/sign-up routes. */
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  /** File uploads (any multipart request) per client per minute. */
  UPLOAD_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
  /** Private file storage directory, outside any public web root. */
  STORAGE_DIR: z.string().min(1).default('.data/uploads'),
  /** Signs short-lived download URLs for private files. Must differ from JWT_ACCESS_SECRET. */
  STORAGE_SIGNING_SECRET: z.string().min(32, 'STORAGE_SIGNING_SECRET must be at least 32 characters'),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  /** How far (km) a request's pickup and drop-off may be from a trip's straight route to count as "on the way". */
  MATCH_CORRIDOR_KM: z.coerce.number().int().min(1).max(200).default(30),
  /** Raw voice recordings are deleted after confirmation, discard, or this many hours, whichever comes first. */
  VOICE_AUDIO_RETENTION_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  /** Voice notes (transcripts) that were never confirmed are deleted after this many days. */
  VOICE_NOTE_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** A conversation is deleted this many days after its last message, once its transport is over. */
  CHAT_RETENTION_DAYS: z.coerce.number().int().min(30).max(1095).default(180),
  /** Speech-to-text. 'none' = users type or correct the text themselves (always available). */
  STT_PROVIDER: z.enum(['none', 'openai_compatible']).default('none'),
  /** Full URL of an OpenAI-compatible /audio/transcriptions endpoint. */
  STT_URL: z.url().optional(),
  STT_API_KEY: z.string().min(1).optional(),
  STT_MODEL: z.string().min(1).max(80).default('whisper-1'),
  /** Phone notifications (Web Push). Without both keys the feature is off and hidden. */
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{87}$/).optional(),
  VAPID_PRIVATE_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  /** Contact given to the push services: https:// or mailto: address. Defaults to the first CORS origin. */
  VAPID_SUBJECT: z.string().regex(/^(https:\/\/|mailto:)/).optional(),
  /** Where private files live: local disk (single server) or any S3-compatible bucket (MinIO, R2, AWS). */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).max(63).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  S3_FORCE_PATH_STYLE: bool.optional(),
  /** Encrypts MFA secrets at rest. Required in production; elsewhere derived from JWT_ACCESS_SECRET. */
  MFA_ENCRYPTION_KEY: z.string().min(32, 'MFA_ENCRYPTION_KEY must be at least 32 characters').optional(),
  /** Admin and support routes need an MFA-verified session. Defaults to true in production. */
  ADMIN_MFA_REQUIRED: bool.optional(),
});

export type Env = Omit<z.output<typeof envSchema>, 'COOKIE_SECURE' | 'ENABLE_SWAGGER' | 'ADMIN_MFA_REQUIRED' | 'MFA_ENCRYPTION_KEY'> & {
  COOKIE_SECURE: boolean;
  ENABLE_SWAGGER: boolean;
  ADMIN_MFA_REQUIRED: boolean;
  MFA_ENCRYPTION_KEY: string;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Empty values (e.g. `S3_ENDPOINT: ${S3_ENDPOINT:-}` in compose) mean "not set".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;
  if (e.STORAGE_SIGNING_SECRET === e.JWT_ACCESS_SECRET) {
    throw new Error('Invalid environment configuration:\n  - STORAGE_SIGNING_SECRET must differ from JWT_ACCESS_SECRET');
  }
  if (e.STT_PROVIDER !== 'none' && (!e.STT_URL || !e.STT_API_KEY)) {
    throw new Error('Invalid environment configuration:\n  - STT_URL and STT_API_KEY are required when STT_PROVIDER is set');
  }
  if (!e.VAPID_PUBLIC_KEY !== !e.VAPID_PRIVATE_KEY) {
    throw new Error('Invalid environment configuration:\n  - VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY go together');
  }
  if (e.STORAGE_DRIVER === 's3' && (!e.S3_ENDPOINT || !e.S3_BUCKET || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY)) {
    throw new Error('Invalid environment configuration:\n  - S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required when STORAGE_DRIVER=s3');
  }
  const isDevLike = e.NODE_ENV !== 'production';
  if (!isDevLike && !e.MFA_ENCRYPTION_KEY) {
    throw new Error('Invalid environment configuration:\n  - MFA_ENCRYPTION_KEY is required in production');
  }
  return {
    ...e,
    MFA_ENCRYPTION_KEY: e.MFA_ENCRYPTION_KEY ?? `dev-only:${e.JWT_ACCESS_SECRET}`,
    ADMIN_MFA_REQUIRED: e.ADMIN_MFA_REQUIRED ?? !isDevLike,
    COOKIE_SECURE: e.COOKIE_SECURE ?? !isDevLike,
    ENABLE_SWAGGER: e.ENABLE_SWAGGER ?? isDevLike,
  };
}

export const ENV = Symbol('ENV');
