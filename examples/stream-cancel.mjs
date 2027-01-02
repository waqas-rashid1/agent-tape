import assert from 'node:assert/strict';
import { record, Session, streamLlm } from '@agent-tape/core';

let opened = 0;
let closed = 0;

const source = async function* () {
  opened++;
  try {
    yield { text: 'first' };
    yield { text: 'second' };
  } finally {
    closed++;
  }
};

function makeOrchestration(bucket) {
  return async (session) => {
    for await (const chunk of streamLlm(
      session,
      'model',
      { prompt: 'stream cancellation demo' },
      source,
      { clock: () => 1 },
    )) {
      bucket.push(chunk);
      break;
    }
  };
}

const captured = [];
const tape = await record(makeOrchestration(captured));
const openedAfterCapture = opened;
const closedAfterCapture = closed;

assert.deepEqual(captured, [{ text: 'first' }]);
assert.equal(openedAfterCapture, 1);
assert.equal(closedAfterCapture, 1);
assert.deepEqual(
  tape.calls.map((call) => call.name),
  ['model.next', 'model.return'],
);

const replayed = [];
const replayRun = await new Session({ mode: 'full', tape }).run(makeOrchestration(replayed));
const openedDuringReplay = opened - openedAfterCapture;
const closedDuringReplay = closed - closedAfterCapture;

assert.equal(replayRun.violation, null);
assert.equal(replayRun.remaining, 0);
assert.deepEqual(replayed, captured);
assert.equal(openedDuringReplay, 0);
assert.equal(closedDuringReplay, 0);

console.log(
  JSON.stringify({
    mode: 'full',
    calls: tape.calls.map((call) => call.name),
    consumed: { capture: captured, replay: replayed },
    source: {
      capture: { opened: openedAfterCapture, closed: closedAfterCapture },
      replay: { opened: openedDuringReplay, closed: closedDuringReplay },
    },
    note: 'Changing pull or cancellation behavior can leave recording bounds; streamLlm records explicit pulls and does not recreate hidden TCP/TLS transport framing.',
  }),
);
