// Starts a throw-away PostgreSQL and applies the real migrations before the integration tests.
// Set TEST_DATABASE_URL to use an existing, disposable database instead (e.g. in CI with PostGIS).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort, migrate, startPostgres } from '../scripts/local-postgres.mjs';

export default async function globalSetup() {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const dir = join(mkdtempSync(join(tmpdir(), 'alocamio-test-')), 'pg');
    globalThis.__ALOCAMIO_PG_DIR__ = dir;
    const started = await startPostgres({
      dir,
      port: await freePort(),
      persistent: false,
      database: 'alocamio_test',
      password: 'test-only',
    });
    globalThis.__ALOCAMIO_PG__ = started.pg;
    url = started.url;
  }
  migrate(url);
  process.env.DATABASE_URL = url;
}
