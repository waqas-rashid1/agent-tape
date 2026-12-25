import { performance } from 'node:perf_hooks';
import { resourceUsage } from 'node:process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const core = await import(pathToFileURL(resolve(process.argv[2])).href);
const timed = async (fn) => {
  const start = performance.now();
  const value = await fn();
  return { ms: performance.now() - start, value };
};
const orchestration = (n) => async (s) => {
  for (let i = 0; i < n; i++) await s.wrapTool('bench.call', () => ({ value: i }))({ i });
};
await core.record(orchestration(100));
const direct = await timed(async () => {
  const fn = async ({ i }) => ({ value: i });
  for (let i = 0; i < 1000; i++) await fn({ i });
});
const recording = await timed(() => core.record(orchestration(1000)));
const tape = await core.record(orchestration(10000));
const replay = await timed(() =>
  new core.Session({ mode: 'full', tape }).run(orchestration(10000)),
);
assert.equal(replay.value.violation, null);
assert.equal(replay.value.remaining, 0);
assert.equal(replay.value.tape.calls.length, 10000);
const left = await core.record(orchestration(5000)),
  right = structuredClone(left);
right.calls[4999].outcome.value = { value: -1 };
const diff = await timed(() => core.traceDiff(left, right));
assert.equal(diff.value.step, 4999);
console.log(
  JSON.stringify({
    record1000Ms: recording.ms,
    direct1000Ms: direct.ms,
    recordOverhead1000Ms: recording.ms - direct.ms,
    replay10000Ms: replay.ms,
    diff5000Ms: diff.ms,
    peakRssMiB: resourceUsage().maxRSS / 1024,
    tapeBytes: Buffer.byteLength(core.sealTape(tape)),
  }),
);
