import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  canonical,
  record,
  readTape,
  writeTape,
  sealTape,
  parseTape,
  Session,
  verify,
  MAX_JSON_DEPTH,
} from '@agent-tape/core';

test('atomic tape writes refuse overwrite, clean temporary files and preserve private permissions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agenttape-io-'));
  try {
    const tape = await record(() => {
      throw new Error('baseline');
    });
    const path = join(directory, 'recording.tape.jsonl');
    const writes = await Promise.allSettled([writeTape(path, tape), writeTape(path, tape)]);
    assert.equal(writes.filter((result) => result.status === 'fulfilled').length, 1);
    assert.deepEqual(await readTape(path), tape);
    assert.deepEqual(await readdir(directory), ['recording.tape.jsonl']);
    if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);
    const before = await readFile(path, 'utf8');
    await assert.rejects(writeTape(path, tape), { code: 'EEXIST' });
    assert.equal(await readFile(path, 'utf8'), before);
    await assert.rejects(writeTape(join(directory, 'bad.json'), tape), /tape.jsonl/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('canonical JSON rejects accessors without invoking them, hidden properties and decorated arrays', () => {
  let invoked = false;
  const getter = Object.defineProperty({}, 'secret', {
    enumerable: true,
    get() {
      invoked = true;
      return 'x';
    },
  });
  const array = ['ok'];
  array[Symbol('hidden')] = 1;
  for (const value of [
    getter,
    array,
    Object.defineProperty({}, 'hidden', { value: 1 }),
    Object.assign([], { x: 1 }),
  ])
    assert.throws(() => canonical(value));
  assert.equal(invoked, false);
  let nested = null;
  for (let i = 0; i < MAX_JSON_DEPTH + 2; i++) nested = [nested];
  assert.throws(() => canonical(nested), /depth/);
});
test('tape reader rejects invalid UTF-8 and non-files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agenttape-invalid-'));
  try {
    const path = join(directory, 'invalid.tape.jsonl');
    await writeFile(path, Buffer.from([0xff]));
    await assert.rejects(readTape(path));
    await assert.rejects(readTape(directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('SDK verification snapshots evidence before orchestration can mutate caller-owned tape', async () => {
  const baseline = async (s) => {
    await s.wrapTool('read', () => 'ok')(null);
    throw new Error('broken');
  };
  const tape = await record(baseline);
  const result = await verify(
    tape,
    async (s) => {
      await baseline(s);
    },
    async (s) => {
      tape.calls.length = 0;
      await s.wrapTool('read', () => 'live')(null);
    },
  );
  assert.equal(result.verdict, 'fixed');
});
test('invalid runtime modes, profiles, patches and schema never silently relax matching', async () => {
  const tape = await record(async () => {});
  for (const options of [
    { mode: 'typo' },
    { mode: 'full', tape, profile: '' },
    { mode: 'counterfactual', tape, overrides: [] },
    { mode: 'counterfactual', tape, overrides: null },
    { mode: 'live', snapshotId: 3 },
  ])
    assert.throws(() => new Session(options));
  const malformed = structuredClone(tape);
  malformed.result.failure = undefined;
  assert.throws(() => sealTape(malformed));
  assert.throws(() => parseTape('{}\n{}\n{}\n'));
});
test('retries preserve recorded errors and exact invocation order', async () => {
  let calls = 0;
  const baseline = async (s) => {
    const operation = s.wrapMcp('mcp.retry', () => {
      if (calls++ === 0) throw new Error('temporary');
      return 'ok';
    });
    try {
      await operation({ attempt: 1 });
    } catch {}
    assert.equal(await operation({ attempt: 2 }), 'ok');
    throw new TypeError('parser');
  };
  const tape = await record(baseline);
  assert.equal((await verify(tape, baseline, baseline)).verdict, 'still_failing');
  assert.equal(calls, 2);
});

test('schema rejects unknown fields instead of silently dropping them on reseal', async () => {
  const tape = await record((s) => s.wrapTool('read', () => null)(null));
  for (const mutate of [
    (t) => {
      t.extra = true;
    },
    (t) => {
      t.header.environment = 'unknown';
    },
    (t) => {
      t.calls[0].extra = 1;
    },
    (t) => {
      t.result.extra = null;
    },
    (t) => {
      t.calls[0].outcome.extra = false;
    },
  ]) {
    const invalid = structuredClone(tape);
    mutate(invalid);
    assert.throws(() => sealTape(invalid));
  }
});

test('candidate cannot introduce concurrent frozen calls into a sequential tape', async () => {
  const baseline = async (s) => {
    await s.wrapTool('one', () => 1)(null);
    await s.wrapTool('two', () => 2)(null);
    throw new Error('baseline');
  };
  const tape = await record(baseline);
  const candidate = async (s) => {
    await Promise.all([s.wrapTool('one', () => 1)(null), s.wrapTool('two', () => 2)(null)]);
  };
  const result = await verify(tape, baseline, candidate);
  assert.equal(result.verdict, 'cannot_judge');
  assert.equal(result.callName, 'two');
});

test('reader and schema reject over-limit artifacts before loading their bodies', async () => {
  const { truncate } = await import('node:fs/promises');
  const { MAX_TAPE_BYTES, MAX_CALLS, validateTape } = await import('@agent-tape/core');
  const directory = await mkdtemp(join(tmpdir(), 'agenttape-size-'));
  try {
    const path = join(directory, 'oversized.tape.jsonl');
    await writeFile(path, '');
    await truncate(path, MAX_TAPE_BYTES + 1);
    await assert.rejects(readTape(path), /64 MiB/);
    const tape = await record(async () => {});
    tape.calls = new Array(MAX_CALLS + 1);
    assert.throws(() => validateTape(tape), /call count/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('version-1 golden fixture remains byte-stable and replayable', async () => {
  const path = new URL('./fixtures/minimal-failure.tape.jsonl', import.meta.url);
  const encoded = await readFile(path, 'utf8');
  const tape = parseTape(encoded);
  assert.equal(sealTape(tape), encoded);
  const { tagFailure } = await import('@agent-tape/core');
  const baseline = async (s) => {
    await s.wrapTool('fixture.read', () => {
      throw new Error('live must not run');
    })({ path: 'fixture.json' });
    throw tagFailure(new TypeError('different message'), 'parser.answer', {
      routeSuffix: '/answer',
      assertionId: 'string-answer',
    });
  };
  const result = await verify(tape, baseline, baseline);
  assert.equal(result.verdict, 'still_failing');
});

test('TraceDiff includes the exact boundary identity at the first differing outcome', async () => {
  const { traceDiff } = await import('@agent-tape/core');
  const left = await record((s) => s.wrapShell('tests.run', () => ({ exitCode: 1 }))(null));
  const right = await record((s) => s.wrapShell('tests.run', () => ({ exitCode: 0 }))(null));
  const difference = traceDiff(left, right);
  assert.equal(difference.callName, 'tests.run');
  assert.equal(difference.kind, 'shell');
  assert.equal(difference.step, 0);
  assert.equal(difference.field, 'outcome');
});

test('reader rejects a BOM prepended after sealing instead of silently stripping changed bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agenttape-bom-'));
  try {
    const path = join(directory, 'modified.tape.jsonl');
    const tape = await record(async () => {});
    await writeFile(
      path,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(sealTape(tape))]),
    );
    await assert.rejects(readTape(path));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('custom Error subclasses keep distinct failure classes without overriding name', async () => {
  class FirstFailure extends Error {}
  class SecondFailure extends Error {}
  const baseline = () => {
    throw new FirstFailure('same message');
  };
  const candidate = () => {
    throw new SecondFailure('same message');
  };
  const tape = await record(baseline);
  assert.equal(tape.result.failure.errorClass, 'FirstFailure');
  assert.equal((await verify(tape, baseline, baseline)).verdict, 'still_failing');
  assert.equal((await verify(tape, baseline, candidate)).verdict, 'diverged');
  const { tagFailure } = await import('@agent-tape/core');
  const tagged = await record(() => {
    throw tagFailure(new FirstFailure(), 'custom.span');
  });
  assert.equal(tagged.result.failure.errorClass, 'FirstFailure');
});

test('live capture preserves error identity and frozen replay preserves JSON error codes', async () => {
  const original = Object.assign(new Error('missing'), {
    code: 'ENOENT',
    errno: -2,
    path: 'fixture',
  });
  let capturing = true;
  const baseline = async (s) => {
    try {
      await s.wrapFs('fs.read', () => {
        throw original;
      })(null);
    } catch (error) {
      if (capturing) assert.equal(error, original);
      assert.equal(error.code, 'ENOENT');
      assert.equal(error.errno, -2);
      assert.equal(error.path, 'fixture');
    }
    throw new TypeError('later parser failure');
  };
  const tape = await record(baseline);
  capturing = false;
  assert.equal(tape.calls[0].outcome.error.properties.code, 'ENOENT');
  assert.equal((await verify(tape, baseline, baseline)).verdict, 'still_failing');
});
test('frozen built-in errors retain instanceof behavior, with distinct public name and class identity', async () => {
  const baseline = async (s) => {
    try {
      await s.wrapTool('parse', () => {
        throw new SyntaxError('invalid');
      })(null);
    } catch (error) {
      assert.ok(error instanceof SyntaxError);
    }
    throw new Error('later');
  };
  const tape = await record(baseline);
  assert.equal((await verify(tape, baseline, baseline)).verdict, 'still_failing');
  class CustomFailure extends Error {}
  const custom = await record((s) =>
    s.wrapTool('custom', () => {
      throw new CustomFailure('custom');
    })(null),
  );
  assert.equal(custom.calls[0].outcome.error.name, 'Error');
  assert.equal(custom.result.failure.errorClass, 'CustomFailure');
  assert.doesNotThrow(() => parseTape(sealTape(custom)));
});
test('unsupported or unsafe error metadata fails closed instead of being silently discarded', async () => {
  await assert.rejects(
    record(async (s) => {
      try {
        await s.wrapTool('request', () => {
          throw Object.assign(new Error('failed'), { response: new Date() });
        })(null);
      } catch {}
    }),
    /Unsupported error metadata for request/,
  );
  const tape = await record((s) =>
    s.wrapTool('read', () => {
      throw new Error('failure');
    })(null),
  );
  for (const mutate of [
    (t) => {
      t.calls[0].outcome.error.builtinType = 'Function';
    },
    (t) => {
      t.calls[0].outcome.error.properties = JSON.parse('{"__proto__":{"polluted":true}}');
    },
    (t) => {
      t.calls[0].outcome.error.properties = [];
    },
  ]) {
    const invalid = structuredClone(tape);
    mutate(invalid);
    assert.throws(() => sealTape(invalid));
  }
});
