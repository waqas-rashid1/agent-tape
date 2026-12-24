import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const version = JSON.parse(await readFile('package.json', 'utf8')).version;
if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version) || version !== process.env.RELEASE_VERSION)
  throw new Error('Release version mismatch');
if (process.env.GITHUB_REF !== 'refs/heads/main') throw new Error('Release must run from main');
if (!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? ''))
  throw new Error('Expected exact release commit');
const existingTag = spawnSync('git', ['rev-parse', '--verify', `refs/tags/v${version}^{commit}`], {
  encoding: 'utf8',
});
if (existingTag.status === 0 && existingTag.stdout.trim() !== process.env.GITHUB_SHA)
  throw new Error('Existing release tag points at different source');
const notes = `docs/releases/v${version}.md`;
await readFile(notes, 'utf8');
const args = [
  'release',
  'create',
  `v${version}`,
  `artifacts/agent-tape-core-${version}.tgz`,
  `artifacts/agent-tape-cli-${version}.tgz`,
  'artifacts/SHA256SUMS',
  '--repo',
  'waqas-rashid1/agent-tape',
  '--target',
  process.env.GITHUB_SHA,
  '--title',
  `AgentTape v${version}`,
  '--notes-file',
  notes,
];
if (version.includes('-')) args.push('--prerelease');
const result = spawnSync('gh', args, { stdio: 'inherit', timeout: 60_000 });
if (result.error) throw result.error;
if (result.status !== 0)
  throw new Error('GitHub release failed; inspect existing tags/releases before retrying');
