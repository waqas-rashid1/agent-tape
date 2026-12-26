import { performance } from 'node:perf_hooks';
import { resourceUsage } from 'node:process';
import { mkdtemp, rm, stat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import {
  writeTapeRecords,
  verifyTapeFile,
  hashes,
  traceDiffFiles,
  archiveTape,
} from '@agent-tape/core';
const mib = Number(process.argv[2] ?? 50);
if (!Number.isFinite(mib) || mib < 1 || mib > 500) throw new Error('MiB must be 1–500');
const dir = await mkdtemp(join(tmpdir(), 'agenttape-bench-'));
try {
  const path = join(dir, 'large.tape.jsonl'),
    compact = join(dir, 'small.tape.jsonl'),
    archive = join(dir, 'archive.zst');
  const payload = 'x'.repeat(32 * 1024),
    count = Math.floor((mib * 1024 * 1024) / payload.length);
  function* records() {
    yield { type: 'header', version: 1, snapshotId: null };
    for (let i = 0; i < count; i++)
      yield {
        type: 'call',
        seq: i,
        kind: 'fs',
        name: 'read',
        input: { path: 'fixture' },
        ...hashes('fs', 'read', { path: 'fixture' }),
        outcome: { ok: true, value: payload },
      };
    yield { type: 'result', failure: null };
  }
  let start = performance.now();
  await writeTapeRecords(path, records(), { chain: true });
  const writeMs = performance.now() - start;
  start = performance.now();
  const verified = await verifyTapeFile(path);
  const verifyMs = performance.now() - start;
  assert.equal(verified.calls, count);
  start = performance.now();
  assert.equal(await traceDiffFiles(path, path), null);
  const diffMs = performance.now() - start;
  await writeTapeRecords(compact, records(), { chain: true, deduplicate: true });
  let deduplicatedBytes = (await stat(compact)).size;
  for (const file of await readdir(compact + '.blobs'))
    deduplicatedBytes += (await stat(join(compact + '.blobs', file))).size;
  await archiveTape(compact, archive);
  const tapeBytes = (await stat(path)).size;
  assert.ok(deduplicatedBytes < tapeBytes / 5);
  assert.ok(resourceUsage().maxRSS / 1024 < 300, 'Streaming RSS budget 300 MiB');
  console.log(
    JSON.stringify(
      {
        targetMiB: mib,
        calls: count,
        writeMs,
        verifyMs,
        diffMs,
        tapeBytes,
        deduplicatedBytes,
        archiveBytes: (await stat(archive)).size,
        peakRssMiB: resourceUsage().maxRSS / 1024,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
