// Local PostgreSQL without Docker, for development and integration tests only.
// It has no PostGIS: from Phase 3 on, use the Docker stack in infra/ (or a server with PostGIS).
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const require = createRequire(import.meta.url);
export const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function freePort() {
  return new Promise((ok, fail) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', fail);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => ok(port));
    });
  });
}

/** Starts a server; returns it with a connection URL for `database`. */
export async function startPostgres({ dir, port, persistent, database, password }) {
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: 'postgres',
    password,
    persistent,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
  });
  const { existsSync } = await import('node:fs');
  const fresh = !existsSync(resolve(dir, 'PG_VERSION'));
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase(database);
  return { pg, url: `postgresql://postgres:${encodeURIComponent(password)}@127.0.0.1:${port}/${database}` };
}

/** Applies all versioned migrations with the Prisma CLI. */
export function migrate(url) {
  const cli = require.resolve('prisma/build/index.js', { paths: [API_DIR] });
  execFileSync(process.execPath, [cli, 'migrate', 'deploy'], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
