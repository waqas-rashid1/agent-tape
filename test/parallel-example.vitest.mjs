import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('records ordered parallel outcomes and replays them with zero live task callbacks', () => {
  const demo = fileURLToPath(new URL('../examples/parallel.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], { encoding: 'utf8', timeout: 15000 });
  expect(JSON.parse(output)).toEqual({
    group: 'inventory.batch',
    concurrency: 2,
    taskOrder: ['a', 'b', 'c'],
    outcomes: [
      { ok: true, value: { sku: 'a', count: 3 } },
      { ok: false, error: { name: 'Error', message: 'Item b missing', code: 'NOT_FOUND' } },
      { ok: true, value: { sku: 'c', count: 5 } },
    ],
    replay: {
      matchesCapture: true,
      outcomesMatch: true,
      consumed: 1,
      remaining: 0,
    },
    liveCalls: {
      capture: 3,
      replay: 0,
    },
    note: 'Outer orchestration remains sequential; nested wrappers and arbitrary concurrent boundaries are unsupported.',
  });
});
