import assert from 'node:assert/strict';
import { record, tagFailure, verify } from '@agent-tape/core';

const counters = {
  baseline: { model: 0, tool: 0 },
  candidate: { model: 0, tool: 0 },
};

function snapshot() {
  return {
    baseline: { ...counters.baseline },
    candidate: { ...counters.candidate },
  };
}

function delta(before, after) {
  return {
    baseline: {
      model: after.baseline.model - before.baseline.model,
      tool: after.baseline.tool - before.baseline.tool,
    },
    candidate: {
      model: after.candidate.model - before.candidate.model,
      tool: after.candidate.tool - before.candidate.tool,
    },
  };
}

let modelReply = { answer: 'wrong' };

function makeOrchestration(bucket, toolKey = 'answer') {
  return async (session) => {
    const fact = await session.wrapTool('tool.lookup', ({ key }) => {
      bucket.tool++;
      return { key, value: 42 };
    })({ key: toolKey });
    const reply = await session.wrapLlm('model.answer', () => {
      bucket.model++;
      return modelReply;
    })({ prompt: 'Return the fact value as a string.', fact });
    if (reply.answer !== '42') {
      throw tagFailure(new Error(`Expected 42, got ${reply.answer}`), 'answer.check');
    }
    return reply.answer;
  };
}

const baseline = makeOrchestration(counters.baseline);
const candidate = makeOrchestration(counters.candidate);
const changedToolCandidate = makeOrchestration(counters.candidate, 'other');

const beforeCapture = snapshot();
const tape = await record(baseline);
const captureDelta = delta(beforeCapture, snapshot());

modelReply = { answer: '42' };

const beforeFixed = snapshot();
const fixed = await verify(tape, baseline, candidate, 'strict', 'partial');
const fixedDelta = delta(beforeFixed, snapshot());

const beforeChangedTool = snapshot();
const changedTool = await verify(tape, baseline, changedToolCandidate, 'strict', 'partial');
const changedToolDelta = delta(beforeChangedTool, snapshot());

assert.equal(fixed.verdict, 'fixed');
assert.equal(changedTool.verdict, 'cannot_judge');
assert.equal(changedTool.callName, 'tool.lookup');

console.log(
  JSON.stringify({
    profile: 'strict',
    mode: 'partial',
    capture: { calls: tape.calls.map((call) => call.name), liveCalls: captureDelta.baseline },
    fixed: { verdict: fixed.verdict, liveCalls: fixedDelta },
    changedTool: {
      verdict: changedTool.verdict,
      callName: changedTool.callName,
      liveCalls: changedToolDelta,
    },
    note: 'Partial mode calls the candidate model live; real model callbacks may cost money.',
  }),
);
