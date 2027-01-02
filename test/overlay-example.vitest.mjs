import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('distinguishes a parser fix from an unrecorded overlay observation', () => {
  const demo = fileURLToPath(new URL('../examples/overlay.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });
  expect(JSON.parse(output)).toEqual({
    calls: ['overlay.list', 'overlay.read'],
    baseline: 'still_failing',
    trimmed: 'fixed',
    extra: { verdict: 'cannot_judge', callName: 'overlay.snapshot' },
  });
});
