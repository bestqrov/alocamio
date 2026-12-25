// Adds PostGIS to the local (embedded) PostgreSQL on Windows, without Docker or admin rights.
// Downloads the official OSGeo bundle, checks its MD5, and copies the extension files into the
// embedded-postgres binaries. Never overwrites PostgreSQL's own files. Safe to run again.
// Re-run after `npm install` reinstalls @embedded-postgres/windows-x64.
// Linux/macOS/CI/production: use the postgis/postgis Docker image instead (infra/docker-compose.yml).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

if (process.platform !== 'win32') {
  console.log('Not Windows: use the postgis/postgis Docker image.');
  process.exit(0);
}

const BUNDLE = 'postgis-bundle-pg17-3.7.0x64';
const URL = `https://download.osgeo.org/postgis/windows/pg17/${BUNDLE}.zip`;
const require = createRequire(import.meta.url);
const native = join(dirname(require.resolve('@embedded-postgres/windows-x64')), '..', 'native');
const marker = join(native, 'share', 'extension', 'postgis.control');

if (existsSync(marker)) {
  console.log('PostGIS is already installed in', native);
  process.exit(0);
}

const work = join(tmpdir(), 'alocamio-postgis');
mkdirSync(work, { recursive: true });
const zip = join(work, `${BUNDLE}.zip`);

async function download(url, to) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${url}`);
  writeFileSync(to, Buffer.from(await res.arrayBuffer()));
}

if (!existsSync(zip)) {
  console.log('Downloading', URL);
  await download(URL, zip);
}
const expected = (await (await fetch(`${URL}.md5`)).text()).match(/[0-9a-f]{32}/)?.[0];
const actual = createHash('md5').update(readFileSync(zip)).digest('hex');
if (!expected || expected !== actual) throw new Error(`Checksum mismatch (expected ${expected}, got ${actual})`);

const out = join(work, 'x');
execFileSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${out}' -Force`], { stdio: 'inherit' });
const src = join(out, BUNDLE);

let copied = 0;
function copyMissing(from, to, filter = () => true) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const s = join(from, name);
    const d = join(to, name);
    if (statSync(s).isDirectory()) copyMissing(s, d, filter);
    else if (filter(name) && !existsSync(d)) {
      cpSync(s, d);
      copied++;
    }
  }
}
copyMissing(join(src, 'bin'), join(native, 'bin'), (n) => n.toLowerCase().endsWith('.dll'));
copyMissing(join(src, 'lib'), join(native, 'lib'));
copyMissing(join(src, 'share'), join(native, 'share'));
console.log(`PostGIS installed: ${copied} files copied into ${native}`);
