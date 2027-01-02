import assert from 'node:assert/strict';
import { Session, parallelCalls, record, traceDiff } from '@agent-tape/core';

let liveCalls = 0;

function makeTasks() {
  return [
    {
      name: 'check_item',
      input: { sku: 'a' },
      run: async ({ sku }) => {
        liveCalls++;
        return { sku, count: 3 };
      },
    },
    {
      name: 'check_item',
      input: { sku: 'b' },
      run: async ({ sku }) => {
        liveCalls++;
        throw Object.assign(new Error(`Item ${sku} missing`), { code: 'NOT_FOUND' });
      },
    },
    {
      name: 'check_item',
      input: { sku: 'c' },
      run: async ({ sku }) => {
        liveCalls++;
        return { sku, count: 5 };
      },
    },
  ];
}

const group = 'inventory.batch';
const concurrency = 2;
const taskOrder = ['a', 'b', 'c'];

function compactOutcome(outcome) {
  if (outcome.ok) return { ok: true, value: outcome.value };
  return {
    ok: false,
    error: {
      name: outcome.error.name,
      message: outcome.error.message,
      code: outcome.error.properties?.code ?? null,
    },
  };
}

let capturedOutcomes = null;
const tape = await record(async (session) => {
  capturedOutcomes = await parallelCalls(session, 'tool', group, makeTasks(), concurrency);
});
const captureCalls = liveCalls;

let replayedOutcomes = null;
const replay = await new Session({ mode: 'full', tape }).run(async (session) => {
  replayedOutcomes = await parallelCalls(session, 'tool', group, makeTasks(), concurrency);
});
const replayCalls = liveCalls - captureCalls;

const outcomes = capturedOutcomes.map(compactOutcome);
const outcomesMatch = JSON.stringify(capturedOutcomes) === JSON.stringify(replayedOutcomes);
const matchesCapture = !replay.violation && traceDiff(tape, replay.tape) === null;

assert.equal(captureCalls, 3);
assert.equal(replayCalls, 0);
assert.equal(matchesCapture, true);
assert.equal(outcomesMatch, true);

console.log(
  JSON.stringify({
    group,
    concurrency,
    taskOrder,
    outcomes,
    replay: {
      matchesCapture,
      outcomesMatch,
      consumed: replay.consumed,
      remaining: replay.remaining,
    },
    liveCalls: {
      capture: captureCalls,
      replay: replayCalls,
    },
    note: 'Outer orchestration remains sequential; nested wrappers and arbitrary concurrent boundaries are unsupported.',
  }),
);
