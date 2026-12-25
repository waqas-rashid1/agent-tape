import { it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  record,
  verify,
  Session,
  FileSession,
  recordFile,
  verifyFile,
  recoverJournal,
  readTape,
  writeTape,
  traceDiff,
  traceDiffFiles,
  parallelCalls,
  streamLlm,
  FileOverlay,
  mcpTool,
  openAiChat,
  anthropicMessages,
} from '@agent-tape/core';
import { packResults } from '../scripts/pack-result.mjs';
let dir;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'agenttape-readiness-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const baseline = async (s) => {
  await s.wrapTool('read', () => 42)(null);
  throw new TypeError('broken');
};
const fixed = async (s) => {
  await s.wrapTool('read', () => {
    throw Error('live callback');
  })(null);
};
const cli = resolve('packages/cli/bin/agenttape.js');
const command = (args, cwd = dir) =>
  spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 20000 });

it('accepts npm 10/11 arrays and npm 12 maps, rejects malformed or incomplete packs', () => {
  const p = ['core', 'cli'].map((n) => ({
    name: '@agent-tape/' + n,
    version: '0.2.0',
    filename: `agent-tape-${n}-0.2.0.tgz`,
    files: [],
  }));
  expect(packResults(JSON.stringify(p))).toEqual(p);
  expect(packResults(JSON.stringify(Object.fromEntries(p.map((e) => [e.name, e]))))).toEqual(p);
  for (const v of [null, {}, [p[0]], [p[0], p[0]], [{ ...p[0], filename: '../bad.tgz' }, p[1]]])
    expect(() => packResults(JSON.stringify(v))).toThrow();
});
it('retains agent name and route on result and missing-call diffs', async () => {
  const a = join(dir, 'a.tape.jsonl'),
    b = join(dir, 'b.tape.jsonl');
  await writeTape(a, await record(baseline, undefined, 'repo-fixer'));
  await writeTape(
    b,
    await record(
      async (s) => {
        await s.wrapTool('read', () => 42)(null);
      },
      undefined,
      'repo-fixer',
    ),
  );
  expect(await traceDiffFiles(a, b)).toMatchObject({
    agentName: 'repo-fixer',
    route: ['read'],
    field: 'result',
  });

  expect(command(['diff', a, b, '--quiet']).stdout).toContain('repo-fixer');
  const extra = join(dir, 'extra.tape.jsonl');
  await writeTape(
    extra,
    await record(
      async (s) => {
        await s.wrapTool('read', () => 42)(null);
        await s.wrapTool('extra', () => null)(null);
      },
      undefined,
      'repo-fixer',
    ),
  );
  expect(await traceDiffFiles(a, extra)).toMatchObject({
    agentName: 'repo-fixer',
    route: ['read', 'extra'],
    callName: 'extra',
    field: 'call',
  });
  for (const [left, right, route, field] of [
    [a, b, ['read'], 'result'],
    [a, extra, ['read', 'extra'], 'call'],
    [extra, a, ['read', 'extra'], 'call'],
  ]) {
    const expected = { agentName: 'repo-fixer', route, field };
    expect(traceDiff(await readTape(left), await readTape(right))).toMatchObject(expected);
    expect(await traceDiffFiles(left, right)).toMatchObject(expected);
  }
});
it('records to disk and verifies without returning all call payloads', async () => {
  const path = join(dir, 'a.tape.jsonl');
  const run = await recordFile(path, baseline, { chain: true, agentName: 'disk' });
  expect(run.recordedCalls).toBe(1);
  expect(run.tape.calls).toEqual([]);
  expect((await verifyFile(path, baseline, fixed)).verdict).toBe('fixed');
  expect((await readTape(path)).header.agentName).toBe('disk');
  expect((await verifyFile(path, baseline, baseline)).verdict).toBe('still_failing');
  expect((await verifyFile(path, baseline, async () => {})).verdict).toBe('diverged');
  const unknown = await verifyFile(path, baseline, async (s) => {
    await fixed(s);
    try {
      await s.wrapTool('missing', () => 0)(null);
    } catch {}
  });
  expect(unknown).toMatchObject({ verdict: 'cannot_judge', callName: 'missing' });
});
it('disk sessions reject changed inputs and snapshot source before live orchestration', async () => {
  const path = join(dir, 'a.tape.jsonl');
  await recordFile(path, baseline);
  const opened = await FileSession.replay(path);
  await writeFile(path, 'corrupt');
  try {
    const run = await opened.session.run(fixed);
    expect(run.violation).toBeNull();
    expect(run.remaining).toBe(0);
  } finally {
    await opened.dispose();
  }
  let ran = false;
  expect(
    (
      await verifyFile(
        path,
        async () => {
          ran = true;
        },
        fixed,
      )
    ).verdict,
  ).toBe('cannot_reproduce');
  expect(ran).toBe(false);
});
it('recovers complete journal records without executing effects or certifying incomplete evidence', async () => {
  const tape = await record(baseline);
  const journal = join(dir, 'run.journal'),
    output = join(dir, 'recovered.tape.jsonl');
  await writeFile(
    journal,
    [tape.header, ...tape.calls].map((x) => JSON.stringify(x) + '\n').join('') + '{"type":',
  );
  await recoverJournal(journal, output);
  const recovered = await readTape(output);
  expect(recovered.calls).toHaveLength(1);
  expect(recovered.header.incomplete).toBe(true);
  expect((await verify(recovered, baseline, fixed)).verdict).toBe('cannot_reproduce');
  expect((await verifyFile(output, baseline, fixed)).verdict).toBe('cannot_reproduce');
  await expect(recoverJournal(journal, output)).rejects.toThrow();
});
it('durable capture preserves error prototypes and refuses existing destinations before executing', async () => {
  const path = join(dir, 'a.tape.jsonl');
  const run = async (s) => {
    try {
      await s.wrapTool('fails', () => {
        throw new RangeError('range');
      })(null);
    } catch (e) {
      if (!(e instanceof RangeError)) throw Error('prototype changed');
    }
    throw new Error('baseline');
  };
  await recordFile(path, run);
  expect((await verifyFile(path, run, run)).verdict).toBe('still_failing');
  let called = false;
  await expect(
    recordFile(path, async () => {
      called = true;
    }),
  ).rejects.toThrow(/existing/);
  expect(called).toBe(false);
});
it('parallel groups execute concurrently but freeze deterministic ordered outcomes', async () => {
  let active = 0,
    peak = 0,
    calls = 0;
  const run = async (s) => {
    const outcomes = await parallelCalls(
      s,
      'tool',
      'group',
      [2, 1, 0].map((i) => ({
        name: 'task' + i,
        input: i,
        run: async () => {
          calls++;
          peak = Math.max(peak, ++active);
          await new Promise((r) => setTimeout(r, 5 * i));
          active--;
          return i;
        },
      })),
      3,
    );
    expect(outcomes.map((o) => o.value)).toEqual([2, 1, 0]);
    throw Error('baseline');
  };
  const tape = await record(run);
  expect(peak).toBe(3);
  expect(calls).toBe(3);
  expect((await verify(tape, run, run)).verdict).toBe('still_failing');
  expect(calls).toBe(3);
});
it('streams each pulled chunk, EOF and cancellation without opening the live source in replay', async () => {
  let live = 0,
    closed = 0;
  const source = async function* () {
    live++;
    try {
      yield { text: 'a' };
      yield { text: 'b' };
    } finally {
      closed++;
    }
  };
  const run = async (s) => {
    const chunks = [];
    for await (const c of streamLlm(s, 'model', { prompt: 'hi' }, source, { clock: () => 1 })) {
      chunks.push(c);
    }
    expect(chunks).toHaveLength(2);
    throw Error('baseline');
  };
  const tape = await record(run);
  expect(tape.calls.map((c) => c.name)).toEqual(['model.next', 'model.next', 'model.next']);
  expect((await verify(tape, run, run)).verdict).toBe('still_failing');
  expect(live).toBe(1);
  expect(closed).toBe(1);
  const cancel = async (s) => {
    for await (const c of streamLlm(s, 'model', { prompt: 'hi' }, source, { clock: () => 1 })) {
      void c;
      break;
    }
    throw Error('baseline');
  };
  const cancelled = await record(cancel);
  expect(cancelled.calls.at(-1).name).toBe('model.return');
  expect((await verify(cancelled, cancel, cancel)).verdict).toBe('still_failing');
  expect((await verify(tape, run, cancel)).verdict).toBe('cannot_judge');
});
it('virtual writes are applied after matching, stay isolated, and reject traversal', async () => {
  const run = async (s) => {
    const overlay = new FileOverlay({ file: 'old' }),
      fs = overlay.bind(s);
    await fs.write('file', 'new');
    expect(overlay.read('file').toString()).toBe('new');
    expect((await fs.read('file')).toString()).toBe('new');
    throw Error('baseline');
  };
  const tape = await record(run);
  expect((await verify(tape, run, run)).verdict).toBe('still_failing');
  expect(() => new FileOverlay({ '../bad': 'x' })).toThrow(/traversal/);
  let overlay;
  const changed = async (s) => {
    overlay = new FileOverlay({ file: 'old' });
    try {
      await overlay.bind(s).write('file', 'changed');
    } catch {}
  };
  expect((await verify(tape, run, changed)).verdict).toBe('cannot_judge');
  expect(overlay.read('file').toString()).toBe('old');
});
it('provider and MCP adapters keep complete JSON inputs and freeze callbacks', async () => {
  let live = 0;
  const run = async (s) => {
    await openAiChat(s, {
      chat: {
        completions: {
          create: async (request) => {
            live++;
            return { request };
          },
        },
      },
    })({ model: 'fake', messages: [] });
    await anthropicMessages(s, {
      messages: {
        create: async (request) => {
          live++;
          return { request };
        },
      },
    })({ model: 'fake', max_tokens: 1, messages: [] });
    await mcpTool(s, 'inventory', 'get', async (request) => {
      live++;
      return { isError: true, content: [{ type: 'text', text: request.name }] };
    })({ id: 1 });
  };
  const tape = await record(run);
  expect(tape.calls[2].input).toMatchObject({
    server: 'inventory',
    tool: 'get',
    arguments: { id: 1 },
    throwOnError: true,
  });
  expect((await verify(tape, run, run)).verdict).toBe('still_failing');
  expect(live).toBe(3);
});
it('CLI config resolves paths relative to config and disk verification uses isolated workers', async () => {
  expect(command(['init', dir]).status).toBe(0);
  const recorded = command(['record', '--config', 'agenttape.config.json', '--disk']);
  expect(recorded.status, recorded.stderr).toBe(1);
  const verified = command(['verify', '--disk']);
  expect(verified.status, verified.stderr).toBe(0);
  expect(JSON.parse(verified.stdout).verdict).toBe('fixed');
  await writeFile(
    join(dir, 'agenttape.config.json'),
    JSON.stringify({ baseline: 'a', candidate: 'b', tape: 'c', unexpected: true }),
  );
  expect(command(['verify']).status).toBe(2);
});

it('snapshots file-session inputs before asynchronous disk access', async () => {
  const path = join(dir, 'snapshot.tape.jsonl');
  await recordFile(path, async (s) => {
    const input = { value: 'before' };
    const p = s.wrapTool('read', (v) => v)(input);
    input.value = 'after';
    expect(await p).toEqual({ value: 'before' });
  });
  expect((await readTape(path)).calls[0].input).toEqual({ value: 'before' });
});

it('partial file verification calls only the live model and preserves strict tool matching', async () => {
  const path = join(dir, 'partial.tape.jsonl');
  let tool = 0,
    model = 0;
  const original = async (s) => {
    const value = await s.wrapLlm('model', () => {
      model++;
      return 'bad';
    })(null);
    await s.wrapTool('tool', () => {
      tool++;
      return 1;
    })(null);
    JSON.parse(value);
  };
  const candidate = async (s) => {
    const value = await s.wrapLlm('model', () => {
      model++;
      return '{}';
    })(null);
    await s.wrapTool('tool', () => {
      tool++;
      return 1;
    })(null);
    JSON.parse(value);
  };
  await recordFile(path, original);
  expect((await verifyFile(path, original, candidate, { mode: 'partial' })).verdict).toBe('fixed');
  expect(model).toBe(2);
  expect(tool).toBe(1);
  expect((await verifyFile(path, original, candidate, { mode: 'counterfactual' })).verdict).toBe(
    'cannot_judge',
  );
});

it('a worker timeout leaves a recoverable journal and removes private worker snapshots', async () => {
  const module = join(dir, 'hanging.mjs'),
    tape = join(dir, 'interrupted.tape.jsonl');
  await writeFile(
    module,
    `export async function run(s){await s.wrapTool('completed',()=>42)(null);setInterval(()=>{},1000);await new Promise(()=>{});}`,
  );
  const before = new Set(
    (await readdir(tmpdir())).filter((n) => n.startsWith('agenttape-worker-')),
  );
  const run = command(['record', module, tape, '--disk', '--timeout-ms', '1000']);
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('timeout');
  const journal = await readFile(tape + '.journal', 'utf8');
  expect(journal).toContain('completed');
  expect(
    (await readdir(tmpdir())).filter((n) => n.startsWith('agenttape-worker-') && !before.has(n)),
  ).toEqual([]);
  const recovered = join(dir, 'recovered.tape.jsonl');
  await recoverJournal(tape + '.journal', recovered);
  expect((await readTape(recovered)).header.incomplete).toBe(true);
});

it('disk replay retains violations from overlapping calls even when caught', async () => {
  const path = join(dir, 'concurrent.tape.jsonl');
  await recordFile(path, baseline);
  const candidate = async (s) => {
    const a = s.wrapTool('read', () => 42)(null);
    const b = s
      .wrapTool(
        'other',
        () => 0,
      )(null)
      .catch(() => {});
    await a;
    await b;
  };
  expect(await verifyFile(path, baseline, candidate)).toMatchObject({
    verdict: 'cannot_judge',
    callName: 'other',
  });
});
