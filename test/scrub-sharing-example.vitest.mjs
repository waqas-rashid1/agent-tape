import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import {
  REDACTION_RULES,
  record,
  scrubTape,
  sealTape,
  tagFailure,
  verifyFile,
  writeTape,
} from '@agent-tape/core';

const fakePassword = 'fake-demo-password-not-real';

it('prints only safe summary metadata and refuses scrubbed verification before running orchestrations', () => {
  const demo = fileURLToPath(new URL('../examples/scrub-sharing.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });

  expect(output).not.toContain(fakePassword);
  expect(JSON.parse(output)).toEqual({
    scrubbed: true,
    redaction: {
      rules: REDACTION_RULES,
      count: 1,
      policyVersion: '1',
    },
    verdict: 'cannot_reproduce',
    invocations: {
      baseline: 0,
      candidate: 0,
    },
    originalUnchanged: true,
    note: 'scrubTape uses best-effort pattern recognition and does not guarantee every secret is removed. Inspect sharing copies manually and prefer capture-time allowlists; scrubbed copies are inspection-only and cannot certify fixes.',
  });
});

it('keeps the original tape unchanged while redacting the sharing copy password field', async () => {
  const run = async (session) => {
    await session.wrapTool('tool.load_config', () => ({
      password: fakePassword,
      env: 'demo',
    }))({ target: 'local' });
    throw tagFailure(new Error('missing endpoint'), 'config.load', {
      routeSuffix: '/config',
      assertionId: 'endpoint-required',
    });
  };
  const original = await record(run);
  const before = sealTape(original);
  const scrubbed = scrubTape(original);

  expect(sealTape(original)).toBe(before);
  expect(original.calls[0].outcome.value.password).toBe(fakePassword);
  expect(scrubbed.calls[0].outcome.value.password).toBe('[REDACTED]');
  expect(sealTape(scrubbed)).not.toContain(fakePassword);
  expect(scrubbed.header.scrubbed).toBe(true);
  expect(scrubbed.header.redaction).toEqual({
    rules: REDACTION_RULES,
    count: 1,
    policyVersion: '1',
  });

  let baselineCalls = 0;
  let candidateCalls = 0;
  const tempDir = await mkdtemp(join(tmpdir(), 'agent-tape-scrub-test-'));
  try {
    const scrubbedPath = join(tempDir, 'shared.tape.jsonl');
    await writeTape(scrubbedPath, scrubbed);
    const verdict = await verifyFile(
      scrubbedPath,
      async (session) => {
        baselineCalls++;
        await run(session);
      },
      async (session) => {
        candidateCalls++;
        await run(session);
      },
    );
    expect(verdict.verdict).toBe('cannot_reproduce');
    expect(baselineCalls).toBe(0);
    expect(candidateCalls).toBe(0);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
