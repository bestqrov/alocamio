import { rm } from 'node:fs/promises';

export default async function globalTeardown() {
  try {
    await globalThis.__ALOCAMIO_PG__?.stop();
  } catch (e) {
    // Windows may keep the stopped server's files locked for a moment: delete the throw-away directory once they are free.
    if (e?.code !== 'EBUSY' || !globalThis.__ALOCAMIO_PG_DIR__) throw e;
    await rm(globalThis.__ALOCAMIO_PG_DIR__, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}
