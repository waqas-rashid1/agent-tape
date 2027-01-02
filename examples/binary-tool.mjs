import assert from 'node:assert/strict';
import { decodeBinary, encodeBinary, record, Session } from '@agent-tape/core';

const expectedBytes = Uint8Array.of(0x00, 0xff, 0x0d, 0x0a);
let liveCalls = 0;

function makeOrchestration(bucket) {
  return async (session) => {
    const envelope = await session.wrapTool('tool.read_bytes', () => {
      liveCalls++;
      return encodeBinary(expectedBytes);
    })({ path: 'synthetic.bin' });
    const decoded = decodeBinary(envelope);
    bucket.envelope = envelope;
    bucket.bytes = [...decoded];
    bucket.byteLength = decoded.byteLength;
  };
}

const captured = {};
const tape = await record(makeOrchestration(captured));
const captureLiveCalls = liveCalls;

assert.equal(captureLiveCalls, 1);
assert.equal(tape.calls[0].outcome.ok, true);
assert.deepEqual(tape.calls[0].outcome.value, captured.envelope);
assert.deepEqual(captured.bytes, [...expectedBytes]);
assert.equal(captured.byteLength, expectedBytes.byteLength);

const replayed = {};
const replayRun = await new Session({ mode: 'full', tape }).run(makeOrchestration(replayed));
const replayLiveCalls = liveCalls - captureLiveCalls;

assert.equal(replayRun.violation, null);
assert.equal(replayRun.remaining, 0);
assert.equal(replayLiveCalls, 0);
assert.deepEqual(replayed, captured);

console.log(
  JSON.stringify({
    mode: 'full',
    callName: tape.calls[0].name,
    envelope: captured.envelope,
    bytes: {
      capture: captured.bytes,
      replay: replayed.bytes,
      byteLength: captured.byteLength,
    },
    liveCalls: {
      capture: captureLiveCalls,
      replay: replayLiveCalls,
    },
    note: 'Base64 is a lossless JSON representation, not redaction, encryption, or automatic shell interception.',
  }),
);
