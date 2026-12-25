import { defineConfig } from 'prisma/config';

// Prisma 7 does not load .env files by itself.
try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file: rely on the real environment */
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` needs no database; migrate commands fail loudly if DATABASE_URL is missing.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
