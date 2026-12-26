import assert from 'node:assert/strict';
import { Session, readTape, record, verify, writeTape } from '@agent-tape/core';

let liveModelCalls = 0;
const request = {
  model: 'local-fake-v1',
  temperature: 0,
  messages: [{ role: 'user', content: 'Return an answer as JSON' }],
};

function modelPort(session: Session) {
  return session.wrapLlm('model.answer', async (_input: typeof request) => {
    liveModelCalls++;
    // Stand-in for an SDK call. Full replay never invokes this callback.
    return '{"answer":42}';
  });
}

async function baseline(session: Session) {
  const response = await modelPort(session)(request);
  // Deliberate bug: JSON.parse does not check that answer is a string.
  JSON.parse(response).answer.toUpperCase();
}

async function candidate(session: Session) {
  const response = await modelPort(session)(request);
  // The request is unchanged; only the orchestration's conversion is fixed.
  const answer = String(JSON.parse(response).answer).toUpperCase();
  assert.equal(answer, '42');
}

const path = process.argv[2] ?? 'first-integration.tape.jsonl';
const captured = await record(baseline);
assert.equal(captured.result.failure?.errorClass, 'TypeError');
await writeTape(path, captured); // Sealed, atomic and no-overwrite.
const tape = await readTape(path); // Validate the saved artifact before replay.
const captureCalls = liveModelCalls;

const replay = await new Session({ mode: 'full', tape }).run(baseline);
assert.equal(replay.violation, null);
assert.equal(replay.remaining, 0);
assert.equal(replay.tape.result.failure?.signature, tape.result.failure?.signature);

// Strict matching is the default. verify reproduces the baseline first.
const verdict = await verify(tape, baseline, candidate);
assert.equal(verdict.verdict, 'fixed');
assert.equal(captureCalls, 1);
assert.equal(liveModelCalls, captureCalls, 'Replay must not call the fake model');
console.log(
  JSON.stringify(
    {
      tape: path,
      record: { calls: captured.calls.length, failure: captured.result.failure?.errorClass },
      replay: { failure: replay.tape.result.failure?.errorClass, remaining: replay.remaining },
      verification: verdict,
      modelCalls: { capture: captureCalls, replayAndVerify: liveModelCalls - captureCalls },
    },
    null,
    2,
  ),
);
