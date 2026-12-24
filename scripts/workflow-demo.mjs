import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const directory = await mkdtemp(join(tmpdir(), 'agenttape-workflow-'));
const cli = resolve('packages/cli/bin/agenttape.js');
const tape = join(directory, 'failure.tape.jsonl');
function command(args, expected) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 30_000 });
  if (result.error) throw result.error;
  if (result.status !== expected) throw new Error(result.stderr + result.stdout);
  console.log(result.stdout.trim());
}
try {
  command(['record', 'examples/repository/baseline.mjs', tape], 1);
  command(
    ['verify', tape, 'examples/repository/baseline.mjs', 'examples/repository/candidate.mjs'],
    0,
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
