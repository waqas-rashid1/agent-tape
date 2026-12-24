import { readFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const version = process.env.RELEASE_VERSION;
if (!version || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version))
  throw new Error('Invalid release version');
function command(binary, args, capture = false) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    timeout: 120_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${binary} ${args[0]} failed: ${result.stderr ?? ''}`);
  return result.stdout;
}
const npmCli = command('which', ['npm'], true).trim();
const npmVersion = command(npmCli, ['--version'], true).trim().split('.').map(Number);
if (
  npmVersion[0] < 11 ||
  (npmVersion[0] === 11 && (npmVersion[1] < 5 || (npmVersion[1] === 5 && npmVersion[2] < 1)))
)
  throw new Error('Trusted publishing requires npm >=11.5.1');
const release = JSON.parse(
  command(
    'gh',
    [
      'release',
      'view',
      `v${version}`,
      '--repo',
      'waqas-rashid1/agent-tape',
      '--json',
      'isDraft,tagName',
    ],
    true,
  ),
);
if (release.isDraft || release.tagName !== `v${version}`)
  throw new Error('Expected a published GitHub Release');
await mkdir('artifacts', { recursive: true });
const files = [`agent-tape-core-${version}.tgz`, `agent-tape-cli-${version}.tgz`, 'SHA256SUMS'];
for (const filename of files)
  command('gh', [
    'release',
    'download',
    `v${version}`,
    '--repo',
    'waqas-rashid1/agent-tape',
    '--dir',
    'artifacts',
    '--pattern',
    filename,
  ]);
const sums = await readFile('artifacts/SHA256SUMS', 'utf8');
for (const name of ['core', 'cli']) {
  const filename = `agent-tape-${name}-${version}.tgz`;
  const data = await readFile(`artifacts/${filename}`);
  const sha256 = createHash('sha256').update(data).digest('hex');
  if (!sums.split('\n').includes(`${sha256}  ${filename}`))
    throw new Error('Release checksum mismatch: ' + filename);
  const response = await fetch(
    `https://registry.npmjs.org/${encodeURIComponent('@agent-tape/' + name)}/${version}`,
  );
  if (response.ok) {
    const existing = await response.json();
    const integrity = 'sha512-' + createHash('sha512').update(data).digest('base64');
    if (existing.dist?.integrity !== integrity)
      throw new Error('Registry already contains different bytes for ' + name);
    console.log(`@agent-tape/${name}@${version} already published with matching integrity`);
    continue;
  }
  if (response.status !== 404) throw new Error('Registry lookup failed: ' + response.status);
  command(npmCli, [
    'publish',
    `./artifacts/${filename}`,
    '--access',
    'public',
    '--provenance',
    '--tag',
    version.includes('-') ? 'next' : 'latest',
  ]);
}
