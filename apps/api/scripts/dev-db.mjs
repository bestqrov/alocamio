// `npm run dev:db` — runs a persistent local PostgreSQL in .data/postgres and applies migrations.
// Stop with Ctrl+C. Put the printed DATABASE_URL in apps/api/.env.
import { resolve } from 'node:path';
import { API_DIR, migrate, startPostgres } from './local-postgres.mjs';

const port = Number(process.env.DEV_DB_PORT ?? 5433);
const password = process.env.DEV_DB_PASSWORD ?? 'alocamio-dev';
const { pg, url } = await startPostgres({
  dir: resolve(API_DIR, '../../.data/postgres'),
  port,
  persistent: true,
  database: 'alocamio',
  password,
});
migrate(url);
console.log(`PostgreSQL ready. DATABASE_URL=${url}`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
