import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { record, scrubTape, sealTape, tagFailure, verifyFile, writeTape } from '@agent-tape/core';

const fakePassword = 'fake-demo-password-not-real';

function makeOrchestration(onInvoke) {
  return async (session) => {
    onInvoke();
    const config = await session.wrapTool('tool.load_config', () => ({
      password: fakePassword,
      env: 'demo',
    }))({ target: 'local' });
    if (config.env === 'demo') {
      throw tagFailure(new Error('missing endpoint'), 'config.load', {
        routeSuffix: '/config',
        assertionId: 'endpoint-required',
      });
    }
    return config;
  };
}

const original = await record(makeOrchestration(() => {}));
const originalSnapshot = sealTape(original);

const scrubbed = scrubTape(original);
assert.equal(sealTape(original), originalSnapshot);
assert.equal(original.calls[0].outcome.ok, true);
assert.equal(original.calls[0].outcome.value.password, fakePassword);
assert.equal(scrubbed.header.scrubbed, true);
assert.equal(scrubbed.calls[0].outcome.ok, true);
assert.equal(scrubbed.calls[0].outcome.value.password, '[REDACTED]');

let baselineCalls = 0;
let candidateCalls = 0;
const tempDir = await mkdtemp(join(tmpdir(), 'agent-tape-scrub-'));
let result;
try {
  const scrubbedPath = join(tempDir, 'shared.tape.jsonl');
  await writeTape(scrubbedPath, scrubbed);
  result = await verifyFile(
    scrubbedPath,
    makeOrchestration(() => {
      baselineCalls++;
    }),
    makeOrchestration(() => {
      candidateCalls++;
    }),
  );
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

assert.equal(result.verdict, 'cannot_reproduce');
assert.equal(baselineCalls, 0);
assert.equal(candidateCalls, 0);

console.log(
  JSON.stringify({
    scrubbed: scrubbed.header.scrubbed,
    redaction: scrubbed.header.redaction,
    verdict: result.verdict,
    invocations: {
      baseline: baselineCalls,
      candidate: candidateCalls,
    },
    originalUnchanged: sealTape(original) === originalSnapshot,
    note: 'scrubTape uses best-effort pattern recognition and does not guarantee every secret is removed. Inspect sharing copies manually and prefer capture-time allowlists; scrubbed copies are inspection-only and cannot certify fixes.',
  }),
);
