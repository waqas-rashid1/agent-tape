import { it, expect } from 'vitest';
import {
  Session,
  record,
  verify,
  judgeCandidate,
  scrubTape,
  sealTape,
  parseTape,
  hashes,
} from '@agent-tape/core';
const call = (s, name = 'shell.exec', input = { args: ['test'], cwd: '/repo' }, kind = 'shell') =>
  s.wrap(kind, name, () => ({ exitCode: 1, stdout: 'bad' }))(input);
const baseline = async (s) => {
  await call(s);
  await call(s, 'fs.read', { path: 'a' }, 'fs');
  throw new TypeError('original');
};
const source = await record(baseline);
const cases = [
  [
    'swallowed extra call',
    async (s) => {
      await call(s);
      await call(s, 'fs.read', { path: 'a' }, 'fs');
      try {
        await call(s, 'hidden');
      } catch {}
    },
  ],
  [
    'swallowed mismatched input',
    async (s) => {
      try {
        await call(s, 'shell.exec', { args: ['other'], cwd: '/repo' });
      } catch {}
    },
  ],
  ['no calls', async () => {}],
  ['truncated run', (s) => call(s)],
  ['reordered calls', (s) => call(s, 'fs.read', { path: 'a' }, 'fs')],
  ['changed kind', (s) => call(s, 'shell.exec', { args: ['test'], cwd: '/repo' }, 'tool')],
  ['changed name', (s) => call(s, 'shell.other')],
  ['changed cwd', (s) => call(s, 'shell.exec', { args: ['test'], cwd: '/other' })],
  [
    'changed path',
    async (s) => {
      await call(s);
      await call(s, 'fs.read', { path: 'b' }, 'fs');
    },
  ],
  ['missing argument', (s) => call(s, 'shell.exec', { cwd: '/repo' })],
  ['extra argument', (s) => call(s, 'shell.exec', { args: ['test'], cwd: '/repo', extra: true })],
  [
    'duplicate identical call',
    async (s) => {
      await call(s);
      await call(s);
    },
  ],
  [
    'concurrent calls',
    async (s) => {
      await Promise.allSettled([call(s), call(s)]);
    },
  ],
  [
    'unawaited call',
    (s) => {
      void call(s);
    },
  ],
  [
    'invalid JSON swallowed',
    async (s) => {
      try {
        await call(s, 'shell.exec', { bad: undefined });
      } catch {}
    },
  ],
  [
    'different failure',
    async (s) => {
      await call(s);
      await call(s, 'fs.read', { path: 'a' }, 'fs');
      throw new RangeError('different');
    },
  ],
  ['same failure', baseline],
  [
    'mutated live shell exit code ignored',
    async (s) => {
      const r = await s.wrapShell('shell.exec', () => ({ exitCode: 0 }))({
        args: ['test'],
        cwd: '/repo',
      });
      await call(s, 'fs.read', { path: 'a' }, 'fs');
      if (r.exitCode) throw new TypeError('original');
    },
  ],
  [
    'different whitespace in arguments',
    (s) => call(s, 'shell.exec', { args: ['test '], cwd: '/repo' }),
  ],
  [
    'relative vs absolute path',
    async (s) => {
      await call(s);
      await call(s, 'fs.read', { path: '/repo/a' }, 'fs');
    },
  ],
  [
    'boundary after all recorded calls',
    async (s) => {
      await call(s);
      await call(s, 'fs.read', { path: 'a' }, 'fs');
      await call(s);
    },
  ],
];
it.each(cases)('never claims fixed: %s', async (_name, candidate) => {
  const result = await verify(source, baseline, candidate);
  expect(result.verdict).not.toBe('fixed');
  if (result.verdict === 'cannot_judge') expect(result.callName).toBeTruthy();
});
it('rejects missing seal, malformed hashes, and scrubbed evidence', async () => {
  expect(() => parseTape(sealTape(source).split('\n').slice(0, -2).join('\n') + '\n')).toThrow();
  const damaged = structuredClone(source);
  damaged.calls[0].inputHash = 'wrong';
  expect((await verify(damaged, baseline, () => {})).verdict).toBe('cannot_reproduce');
  expect((await verify(scrubTape(source), baseline, () => {})).verdict).toBe('cannot_reproduce');
});
it('guards counterfactual certification even through judgeCandidate', async () => {
  const run = await new Session({ mode: 'counterfactual', tape: source }).run(async (s) => {
    await call(s);
    await call(s, 'fs.read', { path: 'a' }, 'fs');
  });
  expect(judgeCandidate(source, run).verdict).toBe('cannot_judge');
});
it('provides exact JSON pointer, expected and actual calls', async () => {
  const v = await verify(source, baseline, (s) =>
    call(s, 'shell.exec', { args: ['build'], cwd: '/repo' }),
  );
  expect(v.diagnostic).toMatchObject({
    step: 0,
    field: '/input/args/0',
    partialRecommended: false,
    expected: { name: 'shell.exec' },
    actual: { name: 'shell.exec' },
  });
});
it('keeps legacy normalization while v2 ignores request IDs only by explicit header', async () => {
  const input = { requestId: 'one', system: 'old', user: 'same' };
  const run = (s) => s.wrapLlm('model', () => null)(input);
  const legacy = await record(run);
  const changed = (s) =>
    s.wrapLlm('model', () => null)({ ...input, requestId: 'two', system: 'new' });
  expect(
    (await new Session({ mode: 'full', tape: legacy, profile: 'structural' }).run(changed))
      .violation,
  ).not.toBeNull();
  const modern = (await new Session({ mode: 'live', structuralVersion: 2 }).run(run)).tape;
  expect(
    (await new Session({ mode: 'full', tape: modern, profile: 'structural' }).run(changed))
      .violation,
  ).toBeNull();
});
it('partial verifies system prompt experiments with live model and frozen tools', async () => {
  let model = 0,
    tool = 0;
  const run = async (s, system) => {
    const r = await s.wrapLlm('model', () => {
      model++;
      return system === 'bad' ? 'bad' : 'good';
    })({ system, user: 'same' });
    await s.wrapTool('tool', () => {
      tool++;
      return null;
    })(null);
    if (r === 'bad') throw new Error('bad');
  };
  const tape = await record((s) => run(s, 'bad'));
  expect(
    (
      await verify(
        tape,
        (s) => run(s, 'bad'),
        (s) => run(s, 'good'),
        'structural',
        'partial',
      )
    ).verdict,
  ).toBe('fixed');
  expect([model, tool]).toEqual([2, 1]);
});
