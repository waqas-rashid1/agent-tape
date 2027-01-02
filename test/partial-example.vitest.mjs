import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('runs candidate model callbacks live while keeping baseline and tool callbacks frozen', () => {
  const demo = fileURLToPath(new URL('../examples/partial.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], { encoding: 'utf8', timeout: 15000 });
  expect(JSON.parse(output)).toEqual({
    profile: 'strict',
    mode: 'partial',
    capture: {
      calls: ['tool.lookup', 'model.answer'],
      liveCalls: { model: 1, tool: 1 },
    },
    fixed: {
      verdict: 'fixed',
      liveCalls: {
        baseline: { model: 0, tool: 0 },
        candidate: { model: 1, tool: 0 },
      },
    },
    changedTool: {
      verdict: 'cannot_judge',
      callName: 'tool.lookup',
      liveCalls: {
        baseline: { model: 0, tool: 0 },
        candidate: { model: 0, tool: 0 },
      },
    },
    note: 'Partial mode calls the candidate model live; real model callbacks may cost money.',
  });
});
