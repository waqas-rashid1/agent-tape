import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { hashes, failureSignature, writeTapeRecords, verifyFile } from '@agent-tape/core';
const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  console.log(`Usage: node --max-old-space-size=128 benchmarks/file-session.mjs [MiB]

Runs full baseline and candidate file-backed replay on synthetic 32 KiB payloads.
Default size is 70 MiB. Accepted integer range is 1–500 MiB.`);
} else {
  const mib = Number(args[0] ?? 70);
  if (!Number.isInteger(mib) || mib < 1 || mib > 500) throw Error('Choose 1–500 MiB');
  const count = mib * 32,
    payload = 'x'.repeat(32768),
    directory = await mkdtemp(join(tmpdir(), 'agenttape-disk-bench-'));
  const path = join(directory, 'large.tape.jsonl');
  try {
    await writeTapeRecords(
      path,
      (function* () {
        yield { type: 'header', version: 1, snapshotId: null };
        for (let i = 0; i < count; i++)
          yield {
            type: 'call',
            seq: i,
            kind: 'tool',
            name: 'read',
            input: { i },
            ...hashes('tool', 'read', { i }),
            outcome: { ok: true, value: payload },
          };
        yield { type: 'result', failure: failureSignature('Error', 'orchestration') };
      })(),
    );
    let live = 0;
    const run = async (s) => {
      for (let i = 0; i < count; i++)
        await s.wrapTool('read', () => {
          live++;
          return '';
        })({ i });
    };
    const start = performance.now();
    const verdict = await verifyFile(
      path,
      async (s) => {
        await run(s);
        throw Error('baseline');
      },
      run,
    );
    const ms = performance.now() - start;
    if (verdict.verdict !== 'fixed' || live !== 0) throw Error('Disk verification failed');
    const report = {
      node: process.version,
      platform: process.platform,
      targetMiB: mib,
      bytes: (await stat(path)).size,
      count,
      verifyMs: ms,
      peakRssMiB: process.resourceUsage().maxRSS / 1024,
      liveCalls: live,
      verdict: verdict.verdict,
      method:
        'Full baseline plus candidate, including snapshot validation; 32 KiB synthetic outcomes; bounded old-space heap.',
    };
    if (report.peakRssMiB > 300)
      throw Error('RSS exceeded 300 MiB budget: ' + JSON.stringify(report));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
