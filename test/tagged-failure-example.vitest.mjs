import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { failureSignature } from '@agent-tape/core';

it('keeps failure identity stable across message changes and diverges on span or assertion changes', () => {
  const demo = fileURLToPath(new URL('../examples/tagged-failure.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });
  const expected = failureSignature('Error', 'parser.answer', '/answer', 'answer-type');
  const expectedAssertion = failureSignature('Error', 'parser.answer', '/answer', 'answer-schema');
  const expectedSpan = failureSignature('Error', 'parser.summary', '/answer', 'answer-type');

  expect(JSON.parse(output)).toEqual({
    mode: 'full',
    identity: expected,
    verdicts: {
      changedMessage: 'still_failing',
      changedAssertion: 'diverged',
      changedSpan: 'diverged',
    },
    signatures: {
      baseline: expected.signature,
      changedAssertion: expectedAssertion.signature,
      changedSpan: expectedSpan.signature,
    },
    liveCalls: {
      capture: 1,
      replay: 0,
    },
    note: 'Failure tags describe where an application error occurred and exclude volatile message text; they are not an independent business-correctness oracle.',
  });
  expect(expectedAssertion.signature).not.toBe(expected.signature);
  expect(expectedSpan.signature).not.toBe(expected.signature);
});
