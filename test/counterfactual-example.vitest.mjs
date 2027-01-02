import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('replays a counterfactual override as exploratory without changing the tape or verdict', () => {
  const demo = fileURLToPath(new URL('../examples/counterfactual.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], { encoding: 'utf8', timeout: 15000 });
  expect(JSON.parse(output)).toEqual({
    overrideStep: 0,
    originalOutcome: { ok: true, value: { retries: 0 } },
    counterfactualOutcome: { ok: true, value: { retries: 2 } },
    counterfactualResult: { status: 'ok', retries: 2 },
    counterfactualFailure: null,
    exploratory: true,
    verdict: null,
    tapeUnchanged: true,
    liveCalls: {
      capture: 1,
      counterfactual: 0,
      verification: 0,
    },
    verification: { verdict: 'still_failing' },
    note: 'Counterfactual overrides are exploratory evidence only and cannot certify a fix.',
  });
});
