export default async function globalTeardown() {
  await globalThis.__ALOCAMIO_PG__?.stop();
}
