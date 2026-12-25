import { performance } from 'node:perf_hooks';
import { record, Session, sealTape, parseTape } from '@agent-tape/core';
const count = Number(process.argv[2] ?? 1000),
  payloadBytes = Number(process.argv[3] ?? 256);
if (
  !Number.isSafeInteger(count) ||
  count < 1 ||
  count > 100000 ||
  !Number.isSafeInteger(payloadBytes) ||
  payloadBytes < 0 ||
  count * (payloadBytes + 1024) > 50 * 1024 * 1024
)
  throw Error('Use 1–100000 calls and a payload size keeping estimated tape below 50 MiB');
let live = 0;
const payload = 'x'.repeat(payloadBytes);
const run = async (s) => {
  for (let i = 0; i < count; i++)
    await s.wrapTool('benchmark.read', () => {
      live++;
      return payload;
    })({ i });
};
const timed = async (fn) => {
  const start = performance.now();
  const value = await fn();
  return { value, ms: performance.now() - start };
};
const capture = await timed(() => record(run)),
  seal = await timed(() => sealTape(capture.value)),
  parse = await timed(() => parseTape(seal.value));
const before = live,
  replay = await timed(() => new Session({ mode: 'full', tape: parse.value }).run(run));
if (live !== before || replay.value.violation || replay.value.remaining)
  throw Error('Replay contract failed');
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      count,
      payloadBytes,
      tapeBytes: Buffer.byteLength(seal.value),
      captureMs: capture.ms,
      sealMs: seal.ms,
      parseMs: parse.ms,
      replayMs: replay.ms,
      replayLiveCalls: live - before,
      peakRssMiB: process.resourceUsage().maxRSS / 1024,
      method:
        'One synthetic run; RSS is whole-process high-water mark, not incremental heap; no universal latency claim.',
    },
    null,
    2,
  ),
);
