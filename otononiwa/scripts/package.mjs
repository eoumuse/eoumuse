import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, writeFile, chmod } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const target = process.argv[2] || 'win-x64';
if (!['win-x64', 'darwin-arm64', 'darwin-x64'].includes(target)) throw new Error('Unsupported release target');
const runtimeVersion = 'v24.22.1';
const base = `https://nodejs.org/dist/${runtimeVersion}/`;
const artifact = target === 'win-x64' ? 'win-x64/node.exe' : `node-${runtimeVersion}-${target}.tar.gz`;
const cache = join(root, '.runtime-cache', target);
await mkdir(cache, { recursive: true });
const hashesResponse = await fetch(base + 'SHASUMS256.txt');
if (!hashesResponse.ok) throw new Error('Cannot retrieve official checksums');
const hashes = await hashesResponse.text();
const expected = hashes.split('\n').map(line => line.trim().split(/\s+/)).find(parts => parts[1] === artifact)?.[0];
if (!expected) throw new Error('Runtime checksum missing: ' + artifact);
const cached = join(cache, target === 'win-x64' ? 'node.exe' : 'runtime.tar.gz');
let bytes;
try { bytes = await readFile(cached); } catch { /* Download below. */ }
if (!bytes || createHash('sha256').update(bytes).digest('hex') !== expected) {
  console.log('Downloading official Node runtime: ' + target);
  const response = await fetch(base + artifact);
  if (!response.ok) throw new Error('Runtime download failed: ' + response.status);
  bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('Runtime checksum mismatch');
  await writeFile(cached, bytes);
}
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const name = `otononiwa-${version}-${target}`;
const releases = join(root, 'releases');
await mkdir(releases, { recursive: true });
// Build each archive from a fresh tree so removed app files never survive an update.
const stagingRoot = await mkdtemp(join(releases, '.package-'));
const stage = join(stagingRoot, name);
await mkdir(join(stage, 'runtime'), { recursive: true });
for (const file of ['server.mjs', 'package.json', 'README.md', 'public', 'apps']) {
  await cp(join(root, file), join(stage, file), { recursive: true });
}
// Node's full license includes notices for its bundled third-party components.
const license = await fetch(`https://raw.githubusercontent.com/nodejs/node/${runtimeVersion}/LICENSE`);
if (!license.ok) throw new Error('Cannot retrieve Node license');
await writeFile(join(stage, 'runtime', 'LICENSE'), await license.text());
await writeFile(join(stage, 'runtime', 'VERSION.txt'), `${runtimeVersion}\n${artifact}\nSHA256 ${expected}\n`);
if (target === 'win-x64') {
  await cp(cached, join(stage, 'runtime', 'node.exe'));
  const cmd = await readFile(join(root, 'Start-Otononiwa.cmd'), 'utf8');
  await writeFile(join(stage, 'Start-Otononiwa.cmd'), cmd.replace(/\r?\n/g, '\r\n'));
} else {
  const node = execFileSync('tar', ['-xOf', cached, `node-${runtimeVersion}-${target}/bin/node`], { maxBuffer: 160 * 1024 * 1024 });
  await writeFile(join(stage, 'runtime', 'node'), node);
  await chmod(join(stage, 'runtime', 'node'), 0o755);
  await cp(join(root, 'Start-Otononiwa.command'), join(stage, 'Start-Otononiwa.command'));
  await chmod(join(stage, 'Start-Otononiwa.command'), 0o755);
}
const archive = join(releases, name + '.zip');
const freshArchive = join(stagingRoot, name + '.zip');
execFileSync('zip', ['-q', '-r', freshArchive, name], { cwd: stagingRoot });
await cp(freshArchive, archive);
const digest = createHash('sha256').update(await readFile(archive)).digest('hex');
await writeFile(archive + '.sha256', digest + '  ' + name + '.zip\n');
console.log(archive);
