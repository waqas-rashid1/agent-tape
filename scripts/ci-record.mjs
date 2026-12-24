import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
await mkdir('artifacts', { recursive: true });
const result = spawnSync(
  process.execPath,
  [
    'packages/cli/bin/agenttape.js',
    'record',
    'examples/repository/baseline.mjs',
    'artifacts/failure.tape.jsonl',
  ],
  { encoding: 'utf8', timeout: 30_000 },
);
if (result.error) throw result.error;
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
if (result.status !== 1 || !JSON.parse(result.stdout).failure)
  throw new Error('Expected a captured baseline failure with exit 1');
