import assert from 'node:assert/strict';
import { Session, record, sealTape, verify } from '@agent-tape/core';

let liveCalls = 0;

async function run(session) {
  const config = await session.wrapTool('tool.fetch_config', () => {
    liveCalls++;
    return { retries: 0 };
  })({ env: 'prod' });
  if (config.retries < 1) {
    throw new Error('Retries must be positive');
  }
  return { status: 'ok', retries: config.retries };
}

const tape = await record(run);
const captureCalls = liveCalls;
const originalSealed = sealTape(tape);

const overrideStep = 0;
let counterfactualResult = null;
const counterfactual = await new Session({
  mode: 'counterfactual',
  tape,
  overrides: { [overrideStep]: { ok: true, value: { retries: 2 } } },
}).run(async (session) => {
  counterfactualResult = await run(session);
});
const counterfactualCalls = liveCalls - captureCalls;
const tapeUnchanged = sealTape(tape) === originalSealed;

const beforeVerify = liveCalls;
const verification = await verify(tape, run, run);
const verifyCalls = liveCalls - beforeVerify;

assert.equal(tapeUnchanged, true);
assert.equal(counterfactualCalls, 0);
assert.equal(counterfactual.violation, null);
assert.equal(counterfactual.tape.result.failure, null);
assert.deepEqual(counterfactualResult, { status: 'ok', retries: 2 });
assert.equal(verification.verdict, 'still_failing');

console.log(
  JSON.stringify({
    overrideStep,
    originalOutcome: tape.calls[overrideStep].outcome,
    counterfactualOutcome: counterfactual.tape.calls[overrideStep].outcome,
    counterfactualResult,
    counterfactualFailure: counterfactual.tape.result.failure,
    exploratory: true,
    verdict: null,
    tapeUnchanged,
    liveCalls: {
      capture: captureCalls,
      counterfactual: counterfactualCalls,
      verification: verifyCalls,
    },
    verification: { verdict: verification.verdict },
    note: 'Counterfactual overrides are exploratory evidence only and cannot certify a fix.',
  }),
);
