import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Session,
  record,
  verify,
  sealTape,
  parseTape,
  traceDiff,
  tagFailure,
  canonical,
  failureSignature,
} from '@agent-tape/core';
import { run as baseline } from '../examples/agent.mjs';
import { run as candidate } from '../examples/fixed.mjs';

test('sealed round trip and all five honest verdicts', async () => {
  const tape = parseTape(sealTape(await record(baseline)));
  assert.equal((await verify(tape, baseline, baseline)).verdict, 'still_failing');
  assert.equal((await verify(tape, baseline, candidate)).verdict, 'fixed');
  assert.equal(
    (
      await verify(tape, baseline, async (s) => {
        await candidate(s);
        throw new RangeError('different');
      })
    ).verdict,
    'diverged',
  );
  const unknown = await verify(tape, baseline, async (s) => {
    await candidate(s);
    try {
      await s.wrapTool('fs.secretRead', () => null)(null);
    } catch {}
  });
  assert.equal(unknown.verdict, 'cannot_judge');
  assert.equal(unknown.callName, 'fs.secretRead');
  assert.equal((await verify(tape, async () => {}, candidate)).verdict, 'cannot_reproduce');
});
test('frozen shell/fs/git/mcp/tool/model never execute live callbacks', async () => {
  let live = 0;
  const run = async (s) => {
    for (const method of ['wrapLlm', 'wrapTool', 'wrapMcp', 'wrapShell', 'wrapFs', 'wrapGit']) {
      const value = await s[method](method, () => {
        live++;
        return { stdout: 'ok', stderr: '', exitCode: 0 };
      })({ cwd: '/repo', args: ['test'] });
      assert.equal(value.stdout, 'ok');
    }
  };
  const tape = await record(run);
  assert.equal(live, 6);
  await new Session({ mode: 'full', tape }).run(run);
  assert.equal(live, 6);
  await new Session({ mode: 'partial', tape }).run(run);
  assert.equal(live, 7);
});
test('strict is default; structural is opt-in and ignores only documented fields', async () => {
  const call = (s, input) => s.wrapLlm('model', () => 'ok')(input);
  const tape = await record((s) => call(s, { system: 'before', timestamp: 'a', user: 'same' }));
  const altered = (s) => call(s, { system: 'after', timestamp: 'b', user: 'same' });
  assert.equal(
    (await new Session({ mode: 'full', tape }).run(altered)).violation.callName,
    'model',
  );
  assert.equal(
    (await new Session({ mode: 'full', tape, profile: 'structural' }).run(altered)).violation,
    null,
  );
  assert.ok(
    (
      await new Session({ mode: 'full', tape, profile: 'structural' }).run((s) =>
        call(s, { user: 'different' }),
      )
    ).violation,
  );
});
test('counterfactual patches outcomes, never mutates source and cannot be used in full', async () => {
  const tape = await record(async (s) => {
    assert.equal(await s.wrapTool('read', () => 'old')(null), 'old');
  });
  const session = new Session({
    mode: 'counterfactual',
    tape,
    overrides: { 0: { ok: true, value: 'new' } },
  });
  const result = await session.run(async (s) => {
    assert.equal(await s.wrapTool('read', () => 'live')(null), 'new');
  });
  assert.equal(result.tape.result.failure, null);
  assert.equal(tape.calls[0].outcome.value, 'old');
  assert.throws(() => new Session({ mode: 'full', tape, overrides: {} }));
  assert.throws(
    () =>
      new Session({ mode: 'counterfactual', tape, overrides: { 9: { ok: true, value: null } } }),
  );
});
test('seals reject edits, truncation, appended records and invalid schema', async () => {
  const tape = await record(baseline);
  const text = sealTape(tape);
  assert.throws(() => parseTape(text.replace('model.generate', 'model.changed')), /seal/);
  assert.throws(() => parseTape(text.slice(0, -1)), /Truncated/);
  assert.throws(() => parseTape(text + '{}\n'));
  const malformed = structuredClone(tape);
  malformed.calls[0].seq = 8;
  assert.throws(() => sealTape(malformed));
  malformed.calls[0].seq = 0;
  malformed.calls[0].inputHash = 'wrong';
  assert.equal((await verify(malformed, baseline, candidate)).verdict, 'cannot_reproduce');
});
test('TraceDiff returns the first changed boundary, result or missing call', async () => {
  const one = await record((s) => s.wrapTool('read', () => 'one')(null));
  const two = await record((s) => s.wrapTool('read', () => 'two')(null));
  assert.equal(traceDiff(one, one), null);
  assert.deepEqual([traceDiff(one, two).step, traceDiff(one, two).field], [0, 'outcome']);
  const empty = await record(async () => {});
  assert.equal(traceDiff(one, empty).field, 'call');
  const failed = await record(async (s) => {
    await s.wrapTool('read', () => 'one')(null);
    throw new Error('oops');
  });
  assert.equal(traceDiff(one, failed).field, 'result');
});
test('failure signatures ignore message noise and retain span/route/assertion identity', async () => {
  const a = tagFailure(new Error('time 1'), 'parser', { routeSuffix: '/answer', assertionId: 'a' });
  const b = tagFailure(new Error('time 2'), 'parser', { routeSuffix: '/answer', assertionId: 'a' });
  const tape = await record(() => {
    throw a;
  });
  assert.equal(
    (
      await verify(
        tape,
        () => {
          throw b;
        },
        () => {
          throw b;
        },
      )
    ).verdict,
    'still_failing',
  );
  assert.notEqual(
    failureSignature('Error', 'parser', '/answer', 'a').signature,
    failureSignature('Error', 'parser', '/other', 'a').signature,
  );
});
test('recorded boundary failures reproduce without executing implementation', async () => {
  let calls = 0;
  const run = (s) =>
    s.wrapShell(
      'tests.run',
      () => {
        calls++;
        throw new TypeError('failed');
      },
      { routeSuffix: '/test' },
    )(null);
  const tape = await record(run);
  assert.equal(tape.result.failure.span, 'tests.run');
  assert.equal((await verify(tape, run, run)).verdict, 'still_failing');
  assert.equal(calls, 1);
});
test('remaining calls cannot become fixed; successful baselines cannot certify a fix', async () => {
  const run = async (s) => {
    await s.wrapTool('one', () => null)(null);
    await s.wrapTool('two', () => null)(null);
    throw new Error('failure');
  };
  const tape = await record(run);
  assert.equal(
    (await verify(tape, run, (s) => s.wrapTool('one', () => null)(null))).verdict,
    'diverged',
  );
  assert.equal(
    (
      await verify(
        await record(async () => {}),
        async () => {},
        async () => {},
      )
    ).verdict,
    'cannot_reproduce',
  );
});
test('concurrent boundaries fail closed even if caught', async () => {
  await assert.rejects(
    record(async (s) => {
      const call = s.wrapTool('concurrent', async () => {
        await new Promise((r) => setTimeout(r, 5));
        return null;
      });
      await Promise.allSettled([call(null), call(null)]);
    }),
    /Concurrent/,
  );
});
test('unawaited boundaries fail closed and sessions are single use', async () => {
  const session = new Session({ mode: 'live' });
  const result = await session.run((s) => {
    void s.wrapTool('later', async () => {
      await new Promise((r) => setTimeout(r, 5));
      return null;
    })(null);
  });
  assert.equal(result.violation.callName, 'later');
  await assert.rejects(
    session.run(async () => {}),
    /single use/,
  );
});
test('canonical JSON is deterministic and rejects silent data loss', () => {
  assert.equal(canonical({ b: 1, a: 2 }), canonical({ a: 2, b: 1 }));
  for (const value of [
    undefined,
    NaN,
    Infinity,
    -0,
    1n,
    new Date(),
    Buffer.from('x'),
    [, ,],
    { x: undefined },
  ])
    assert.throws(() => canonical(value));
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => canonical(cycle));
});

test('unsupported outputs invalidate recording even if orchestration catches the error', async () => {
  await assert.rejects(
    record(async (s) => {
      try {
        await s.wrapTool('binary.read', () => Buffer.from('private'))(null);
      } catch {}
    }),
    /Unsupported output for binary.read/,
  );
});
test('strict input mismatch reports exact call and cannot certify a fix', async () => {
  const run = async (s) => {
    await s.wrapTool('file.read', () => 'x')({ path: 'a' });
    throw new Error('failure');
  };
  const tape = await record(run);
  const result = await verify(tape, run, (s) => s.wrapTool('file.read', () => 'x')({ path: 'b' }));
  assert.equal(result.verdict, 'cannot_judge');
  assert.equal(result.callName, 'file.read');
});
