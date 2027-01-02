import assert from 'node:assert/strict';
import { failureSignature, record, tagFailure, verify } from '@agent-tape/core';

let liveCalls = 0;

function makeOrchestration({ message, span, routeSuffix, assertionId }) {
  return async (session) => {
    const response = await session.wrapLlm('model.answer', () => {
      liveCalls++;
      return { answer: 'invalid-payload' };
    })({ prompt: 'summarize' });
    if (response.answer !== 'ok') {
      throw tagFailure(new Error(message), span, { routeSuffix, assertionId });
    }
    return response;
  };
}

const baseSpec = {
  message: 'parse error during run 1',
  span: 'parser.answer',
  routeSuffix: '/answer',
  assertionId: 'answer-type',
};

const baseline = makeOrchestration(baseSpec);
const changedMessage = makeOrchestration({
  ...baseSpec,
  message: 'parse error during run 2 with different wording',
});
const changedAssertion = makeOrchestration({
  ...baseSpec,
  assertionId: 'answer-schema',
});
const changedSpan = makeOrchestration({
  ...baseSpec,
  span: 'parser.summary',
});

const tape = await record(baseline);
const captureCalls = liveCalls;

const expectedIdentity = failureSignature(
  'Error',
  baseSpec.span,
  baseSpec.routeSuffix,
  baseSpec.assertionId,
);
assert.equal(captureCalls, 1);
assert.deepEqual(tape.result.failure, expectedIdentity);

const changedMessageResult = await verify(tape, baseline, changedMessage);
const changedAssertionResult = await verify(tape, baseline, changedAssertion);
const changedSpanResult = await verify(tape, baseline, changedSpan);
const replayCalls = liveCalls - captureCalls;

assert.equal(replayCalls, 0);
assert.equal(changedMessageResult.verdict, 'still_failing');
assert.equal(changedAssertionResult.verdict, 'diverged');
assert.equal(changedSpanResult.verdict, 'diverged');

const assertionIdentity = failureSignature(
  'Error',
  baseSpec.span,
  baseSpec.routeSuffix,
  'answer-schema',
);
const spanIdentity = failureSignature(
  'Error',
  'parser.summary',
  baseSpec.routeSuffix,
  baseSpec.assertionId,
);
assert.notEqual(assertionIdentity.signature, expectedIdentity.signature);
assert.notEqual(spanIdentity.signature, expectedIdentity.signature);

console.log(
  JSON.stringify({
    mode: 'full',
    identity: expectedIdentity,
    verdicts: {
      changedMessage: changedMessageResult.verdict,
      changedAssertion: changedAssertionResult.verdict,
      changedSpan: changedSpanResult.verdict,
    },
    signatures: {
      baseline: expectedIdentity.signature,
      changedAssertion: assertionIdentity.signature,
      changedSpan: spanIdentity.signature,
    },
    liveCalls: {
      capture: captureCalls,
      replay: replayCalls,
    },
    note: 'Failure tags describe where an application error occurred and exclude volatile message text; they are not an independent business-correctness oracle.',
  }),
);
