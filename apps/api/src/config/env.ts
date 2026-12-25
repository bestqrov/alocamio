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
  /** Speech-to-text. 'none' = users type or correct the text themselves (always available). */
  STT_PROVIDER: z.enum(['none', 'openai_compatible']).default('none'),
  /** Full URL of an OpenAI-compatible /audio/transcriptions endpoint. */
  STT_URL: z.url().optional(),
  STT_API_KEY: z.string().min(1).optional(),
  STT_MODEL: z.string().min(1).max(80).default('whisper-1'),
});

export type Env = Omit<z.output<typeof envSchema>, 'COOKIE_SECURE' | 'ENABLE_SWAGGER'> & {
  COOKIE_SECURE: boolean;
  ENABLE_SWAGGER: boolean;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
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
  const isDevLike = e.NODE_ENV !== 'production';
  return {
    ...e,
    COOKIE_SECURE: e.COOKIE_SECURE ?? !isDevLike,
    ENABLE_SWAGGER: e.ENABLE_SWAGGER ?? isDevLike,
  };
}

export const ENV = Symbol('ENV');
