import { it, expect } from 'vitest';
import { performance } from 'node:perf_hooks';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  record,
  Session,
  traceDiff,
  scrubTape,
  writeTape,
  traceDiffFiles,
  collectLlmStream,
} from '@agent-tape/core';
import { htmlDiff, githubMarkdown } from '../packages/cli/dist/presentation.js';
import { doctor, initProject } from '../packages/cli/dist/onboarding.js';
it('performance smoke preserves workload counts and bounded artifacts across new modules', async () => {
  const start = performance.now(),
    dir = await mkdtemp(join(tmpdir(), 'agenttape-perf-'));
  try {
    const run = async (s) => {
      for (let i = 0; i < 1000; i++) await s.wrapTool('step', () => i)({ i });
    };
    const tape = await record(run),
      replay = await new Session({ mode: 'full', tape }).run(run);
    expect(replay.consumed).toBe(1000);
    expect(replay.remaining).toBe(0);
    expect(traceDiff(tape, tape)).toBeNull();
    expect(scrubTape(tape).header.redaction.count).toBe(0);
    const path = join(dir, 'a.tape.jsonl');
    await writeTape(path, tape);
    expect(await traceDiffFiles(path, path)).toBeNull();
    expect(htmlDiff(tape, tape, null).length).toBeLessThan(2_000_000);
    expect(githubMarkdown({ verdict: 'fixed' }, 'reproduce').length).toBeLessThan(1000);
    expect(
      (
        await collectLlmStream(
          (async function* () {
            for (let i = 0; i < 1000; i++) yield i;
          })(),
          () => 0,
        )
      ).chunks,
    ).toHaveLength(1000);
    await initProject(dir);
    expect((await doctor(dir)).filesScanned).toBeGreaterThan(0);
    // Broad hang budget, not a hardware-independent sub-second SLA. Measured medians live in benchmarks/.
    expect(performance.now() - start).toBeLessThan(15000);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
