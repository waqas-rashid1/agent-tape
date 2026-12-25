import { it, expect } from 'vitest';
import { readTape, verify, Session, traceDiff, sealTape, parseTape } from '@agent-tape/core';
import { readFile } from 'node:fs/promises';
import { retryAgent, caughtAgent, taggedAgent } from '../examples/retry-contract.mjs';
for (const [name, agent, count] of [
  ['retry', retryAgent, 2],
  ['caught', caughtAgent, 1],
]) {
  it(`replays stable ${name} golden error metadata and verifies within the same path`, async () => {
    const tape = await readTape(`test/fixtures/${name}-failure.tape.jsonl`);
    const bytes = await readFile(`test/fixtures/${name}-failure.tape.jsonl`, 'utf8');
    expect(sealTape(parseTape(bytes))).toBe(bytes);
    expect(tape.calls).toHaveLength(count);
    expect((await verify(tape, agent, (s) => agent(s, true))).verdict).toBe('fixed');
    expect((await verify(tape, agent, agent)).verdict).toBe('still_failing');
    const replay = await new Session({ mode: 'full', tape }).run(agent);
    expect(traceDiff(tape, replay.tape)).toBeNull();
    expect(replay.violation).toBeNull();
  });
}

it('changed retry arguments report the exact boundary', async () => {
  const tape = await readTape('test/fixtures/retry-failure.tape.jsonl');
  const verdict = await verify(tape, retryAgent, async (s) => {
    await s.wrapTool('service.read', () => null)({ resource: 'changed', attempt: 0 });
  });
  expect(verdict).toMatchObject({ verdict: 'cannot_judge', callName: 'service.read' });
});

it('retains uncaught tagged assertion identity in a golden tape', async () => {
  const bytes = await readFile('test/fixtures/tagged-failure.tape.jsonl', 'utf8'),
    tape = parseTape(bytes);
  expect(sealTape(tape)).toBe(bytes);
  expect(tape.result.failure).toMatchObject({
    span: 'answer.validate',
    routeSuffix: '/answer',
    assertionId: 'expected-answer',
  });
  expect((await verify(tape, taggedAgent, taggedAgent)).verdict).toBe('still_failing');
});
