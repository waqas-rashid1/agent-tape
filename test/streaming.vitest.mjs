import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, readdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import * as core from '@agent-tape/core';
let dir;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'agenttape-stream-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const fixture = () =>
  core.record(async (s) => {
    for (let i = 0; i < 8; i++)
      await s.wrapFs('read', () => 'x'.repeat(8192))({ path: 'same', system: 'y'.repeat(8192) });
  });
describe('streaming tape I/O', () => {
  it('loads the exact legacy format and writes identical default bytes', async () => {
    const tape = await fixture(),
      path = join(dir, 'old.tape.jsonl');
    await writeFile(path, core.sealTape(tape));
    expect(await core.readTape(path)).toEqual(tape);
    const next = join(dir, 'new.tape.jsonl');
    await core.writeTape(next, tape);
    expect(await readFile(next, 'utf8')).toBe(await readFile(path, 'utf8'));
  });
  it('streams header/calls/result with a validated trailer', async () => {
    const tape = await fixture(),
      path = join(dir, 'a.tape.jsonl');
    await core.writeTapeRecords(
      path,
      (async function* () {
        yield tape.header;
        yield* tape.calls;
        yield tape.result;
      })(),
      { chain: true },
    );
    const records = [];
    for await (const record of core.iterateTape(path)) records.push(record);
    expect(records).toHaveLength(10);
    expect(await core.verifyTapeFile(path)).toMatchObject({
      valid: true,
      calls: 8,
      integrity: 'chain-sha256',
    });
    expect(core.parseTape(await readFile(path, 'utf8')).calls).toEqual(tape.calls);
  });
  it('detects altered prevHash even with a recomputed legacy seal', async () => {
    const path = join(dir, 'a.tape.jsonl');
    await core.writeTape(path, await fixture(), { chain: true });
    const lines = (await readFile(path, 'utf8')).trimEnd().split('\n');
    const c = JSON.parse(lines[1]);
    c.prevHash = 'a'.repeat(64);
    lines[1] = core.canonical(c);
    const seal = JSON.parse(lines.pop());
    seal.digest = createHash('sha256')
      .update(lines.join('\n') + '\n')
      .digest('hex');
    await writeFile(path, lines.join('\n') + '\n' + core.canonical(seal) + '\n');
    await expect(core.verifyTapeFile(path)).rejects.toThrow(/:2:.*prevHash/);
  });
  it('deduplicates payloads and detects corrupted or missing blobs', async () => {
    const path = join(dir, 'a.tape.jsonl'),
      tape = await fixture();
    await core.writeTape(path, tape, { deduplicate: true, chain: true });
    expect(await readdir(path + '.blobs')).toHaveLength(2);
    expect((await core.readTape(path)).calls).toEqual(tape.calls);
    expect((await readFile(path)).length).toBeLessThan(core.sealTape(tape).length / 4);
    const file = join(path + '.blobs', (await readdir(path + '.blobs'))[0]);
    await writeFile(file, '{}');
    await expect(core.readTape(path)).rejects.toThrow(/digest/);
    await rm(file);
    await expect(core.readTape(path)).rejects.toThrow();
  });
  it.each(['truncated', 'appended', 'utf8', 'oversized', 'line'])(
    'fails closed for %s input',
    async (kind) => {
      const path = join(dir, 'a.tape.jsonl');
      const text = core.sealTape(await fixture());
      await writeFile(
        path,
        kind === 'truncated'
          ? text.slice(0, -1)
          : kind === 'appended'
            ? text + '{}\n'
            : kind === 'utf8'
              ? Buffer.from([255, 10])
              : text,
      );
      await expect(
        core.readTape(
          path,
          kind === 'oversized' ? { maxBytes: 10 } : kind === 'line' ? { maxLineBytes: 10 } : {},
        ),
      ).rejects.toThrow();
    },
  );
  it('rejects traversal references and duplicate payload representations', async () => {
    const path = join(dir, 'a.tape.jsonl');
    await core.writeTape(path, await fixture(), { deduplicate: true });
    const text = await readFile(path, 'utf8');
    const lines = text.trimEnd().split('\n');
    const value = JSON.parse(lines[1]);
    value.inputRef = '../secret';
    lines[1] = JSON.stringify(value);
    await writeFile(path, lines.join('\n') + '\n');
    await expect(core.readTape(path)).rejects.toThrow(/reference/);
  });
  it('never replaces a tape and removes temporary files on invalid records', async () => {
    const path = join(dir, 'a.tape.jsonl'),
      tape = await fixture();
    await core.writeTape(path, tape);
    await expect(core.writeTape(path, tape)).rejects.toThrow();
    await expect(
      core.writeTapeRecords(join(dir, 'bad.tape.jsonl'), [tape.header]),
    ).rejects.toThrow();
    expect((await readdir(dir)).filter((x) => x.endsWith('.tmp'))).toEqual([]);
  });
  it('archives sidecars into a standalone zstd file and enforces decompression limits', async () => {
    const path = join(dir, 'a.tape.jsonl'),
      archive = join(dir, 'a.zst'),
      restored = join(dir, 'b.tape.jsonl');
    const tape = await fixture();
    await core.writeTape(path, tape, { deduplicate: true, chain: true });
    await core.archiveTape(path, archive);
    await rm(path + '.blobs', { recursive: true });
    await core.restoreArchive(archive, restored);
    expect((await core.readTape(restored)).calls).toEqual(tape.calls);
    await expect(core.restoreArchive(archive, join(dir, 'small.tape.jsonl'), 10)).rejects.toThrow(
      /limit/,
    );
    expect((await readFile(archive)).length).toBeLessThan(core.sealTape(tape).length / 4);
  });
});

it('deduplicates repeated system prompts across different user messages', async () => {
  const path = join(dir, 'prompts.tape.jsonl'),
    system = 'shared '.repeat(2000);
  const tape = await core.record(async (s) => {
    for (let i = 0; i < 3; i++)
      await s.wrapLlm('model', () => null)({ system, user: 'message ' + i });
  });
  await core.writeTape(path, tape, { deduplicate: true });
  expect(await readdir(path + '.blobs')).toHaveLength(1);
  expect((await core.readTape(path)).calls).toEqual(tape.calls);
});
it('streaming diff drains and checks the trailer after an early divergence', async () => {
  const a = join(dir, 'a.tape.jsonl'),
    b = join(dir, 'b.tape.jsonl');
  await core.writeTape(a, await core.record((s) => s.wrapTool('one', () => 1)(null)));
  await core.writeTape(b, await core.record((s) => s.wrapTool('one', () => 2)(null)));
  expect((await core.traceDiffFiles(a, b)).route).toEqual(['one']);
  await writeFile(b, (await readFile(b, 'utf8')).replace(/"digest":"[a-f0-9]+"/, '"digest":"bad"'));
  await expect(core.traceDiffFiles(a, b)).rejects.toThrow(/seal/);
});
it('bounds expanded payload parts and rejects duplicate or prototype paths', async () => {
  const path = join(dir, 'parts.tape.jsonl');
  const tape = await core.record((s) =>
    s.wrapLlm('model', () => null)({ system: 'a'.repeat(8192), other: 'b'.repeat(8192) }),
  );
  await core.writeTape(path, tape, { deduplicate: true });
  await expect(core.readTape(path, { maxLineBytes: 12000 })).rejects.toThrow(/blob|limit/i);
  const original = (await readFile(path, 'utf8')).trimEnd().split('\n');
  for (const attack of ['duplicate', 'prototype']) {
    const lines = [...original],
      call = JSON.parse(lines[1]);
    if (attack === 'duplicate') call.inputParts.push(call.inputParts[0]);
    else call.inputParts[0].path = ['__proto__', 'polluted'];
    lines[1] = core.canonical(call);
    const seal = JSON.parse(lines.pop());
    seal.digest = createHash('sha256')
      .update(lines.join('\n') + '\n')
      .digest('hex');
    await writeFile(path, lines.join('\n') + '\n' + core.canonical(seal) + '\n');
    await expect(core.readTape(path)).rejects.toThrow(/payload/);
    expect({}.polluted).toBeUndefined();
  }
});
