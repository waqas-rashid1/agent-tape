import { it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record, writeTape, traceDiff } from '@agent-tape/core';
import { htmlDiff, terminalDiff, githubMarkdown } from '../packages/cli/dist/presentation.js';
import { initProject, doctor } from '../packages/cli/dist/onboarding.js';
let dir;
const cli = fileURLToPath(new URL('../packages/cli/bin/agenttape.js', import.meta.url));
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'agenttape-cli-v2-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const run = (...args) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 15000 });
it('checks integrity and returns exact line errors without raw stacks', async () => {
  const path = join(dir, 'a.tape.jsonl');
  await writeTape(path, await record(async () => {}), { chain: true });
  expect(JSON.parse(run('verify', path).stdout)).toMatchObject({
    valid: true,
    integrity: 'chain-sha256',
  });
  await writeFile(path, 'bad\n');
  const result = run('verify', path);
  expect(result.status).toBe(2);
  expect(result.stderr).toContain(path + ':1:');
  expect(result.stderr).not.toContain('at Decoder');
  expect(run('verify', path, '--debug').stderr).toContain('Error:');
});
it('scaffolds a runnable baseline and candidate without overwriting files', async () => {
  const result = await initProject(dir);
  expect(result.files).toHaveLength(5);
  const tape = join(dir, 'a.tape.jsonl');
  expect(run('record', join(dir, 'agenttape/baseline.mjs'), tape, '--chain').status).toBe(1);
  const verified = run(
    'verify',
    tape,
    join(dir, 'agenttape/baseline.mjs'),
    join(dir, 'agenttape/candidate.mjs'),
    '--match',
    'strict',
  );
  expect(verified.status).toBe(0);
  expect(JSON.parse(verified.stdout).verdict).toBe('fixed');
  expect(
    run(
      'verify',
      tape,
      join(dir, 'agenttape/baseline.mjs'),
      join(dir, 'agenttape/candidate.mjs'),
      '--format',
      'github-md',
    ).stdout,
  ).toContain('Frozen model calls: 2');
  await expect(initProject(dir)).rejects.toThrow(/existing/);
});
it('displays local-only onboarding commands with recording exit guidance', async () => {
  const expected = [
    'npx --no-install agenttape record agenttape/baseline.mjs agenttape/failure.tape.jsonl (expected exit 1)',
    'npx --no-install agenttape verify agenttape/failure.tape.jsonl agenttape/baseline.mjs agenttape/candidate.mjs',
  ];
  const sdkDir = join(dir, 'sdk project');
  const cliDir = join(dir, 'cli project');
  expect((await initProject(sdkDir)).next.slice(1, 3)).toEqual(expected);
  const initialized = run('init', cliDir);
  expect(initialized.status).toBe(0);
  expect(JSON.parse(initialized.stdout).next.slice(1, 3)).toEqual(expected);
  const workflow = await readFile(join(cliDir, '.github/workflows/agenttape.yml'), 'utf8');
  expect(workflow).toContain(
    'npx --no-install agenttape record agenttape/baseline.mjs agenttape/failure.tape.jsonl\n          status=$?\n          test "$status" -eq 1',
  );
  expect(workflow).toContain(
    'npx --no-install agenttape verify agenttape/failure.tape.jsonl agenttape/baseline.mjs agenttape/candidate.mjs',
  );
});
it('renders a local-only Markdown reproduction command without changing argument quoting', async () => {
  const left = join(dir, "left's trace.tape.jsonl");
  const right = join(dir, 'right trace.tape.jsonl');
  await writeTape(left, await record((s) => s.wrapTool('tool', () => 'left')(null)));
  await writeTape(right, await record((s) => s.wrapTool('tool', () => 'right')(null)));
  const result = run('diff', left, right, '--format', 'github-md', '--debug');
  expect(result.status).toBe(1);
  const quotedLeft = "'" + left.replaceAll("'", "'\\''") + "'";
  const quotedRight = "'" + right.replaceAll("'", "'\\''") + "'";
  const command = `npx --no-install agenttape 'diff' ${quotedLeft} ${quotedRight} '--format' 'github-md'`;
  expect(result.stdout.split('\n').find((line) => line.startsWith('npx '))).toBe(command);
});
it('doctor reports heuristic calls with file/line and stable workspace hash', async () => {
  await writeFile(
    join(dir, 'agent.ts'),
    "// test\nfetch('https://example.test')\nimport x from 'node:child_process';\n",
  );
  const a = await doctor(dir),
    b = await doctor(dir);
  expect(a.workspaceHash).toBe(b.workspaceHash);
  expect(a.warnings.map((w) => w.line)).toEqual([2, 3]);
  expect(a.nodeSupported).toBe(true);
  expect(run('doctor', dir).status).toBe(0);
});
it('renders safe HTML, terminal output and GitHub Markdown from hostile recorded text', async () => {
  const left = await record((s) =>
    s.wrapTool('tool', () => '</script><img src=x onerror=alert(1)>')(null),
  );
  const right = await record((s) => s.wrapTool('tool', () => '<script>alert(2)</script>')(null));
  const diff = traceDiff(left, right),
    html = htmlDiff(left, right, diff);
  expect(html).not.toContain('<img src=x');
  expect(html).toContain("connect-src 'none'");
  expect(html).toContain('textContent');
  expect(terminalDiff(diff, left, false, true)).toContain('step 0');
  expect(githubMarkdown({ firstDivergence: diff }, 'npx agenttape diff a b')).toContain(
    'Dollar savings: not measured',
  );
  const a = join(dir, 'a.tape.jsonl'),
    b = join(dir, 'b.tape.jsonl'),
    out = join(dir, 'diff.html');
  await writeTape(a, left);
  await writeTape(b, right);
  expect(run('diff', a, b, '--html', out, '--json').status).toBe(1);
  expect(await readFile(out, 'utf8')).toContain('TraceDiff');
  expect(run('diff', a, b, '--quiet').stdout).toContain('DIVERGED step 0');
  expect(run('diff', a, b, '--format', 'github-md').stdout).toContain('Reproduce:');
  expect(run('diff', a, b, '--html', out).status).toBe(2);
});
it('marks only the terminal previews that were shortened', async () => {
  const tape = await record(async () => {});
  const previews = (left, right) =>
    terminalDiff({ step: 0, field: 'output', left, right }, tape).split('\n').slice(-2);
  const fits = 'a'.repeat(238);
  expect(previews(fits, fits + 'b')).toEqual([`- "${fits}"`, `+ "${fits}b … [truncated]`]);
  expect(previews('short\u007f', fits + '😀')).toEqual(['- "short?"', `+ "${fits} … [truncated]`]);
  expect(previews(fits + '😀', 1)).toEqual([`- "${fits} … [truncated]`, '+ 1']);
});
it('keeps long values complete in the JSON output of diff', async () => {
  const a = join(dir, 'a.tape.jsonl'),
    b = join(dir, 'b.tape.jsonl'),
    long = 'x'.repeat(500);
  await writeTape(a, await record((s) => s.wrapTool('tool', () => 'short')(null)));
  await writeTape(b, await record((s) => s.wrapTool('tool', () => long)(null)));
  const { stdout } = run('diff', a, b, '--json');
  expect(stdout).toContain(long);
  expect(stdout).not.toContain('[truncated]');
});
it('scrub, archive and restore CLI commands preserve valid sealed sharing copies', async () => {
  const a = join(dir, 'a.tape.jsonl'),
    b = join(dir, 'b.tape.jsonl'),
    z = join(dir, 'a.zst'),
    c = join(dir, 'c.tape.jsonl');
  await writeTape(a, await record((s) => s.wrapTool('read', () => ({ password: 'secret' }))(null)));
  expect(run('scrub', a, b).status).toBe(0);
  expect(await readFile(b, 'utf8')).not.toContain('"password":"secret"');
  expect(run('archive', b, z).status).toBe(0);
  expect(run('restore', z, c).status).toBe(0);
  expect(JSON.parse(run('verify', c).stdout).scrubbed).toBe(true);
});
it('retains structured mismatch diagnostics over worker IPC', async () => {
  await initProject(dir);
  const a = join(dir, 'a.tape.jsonl'),
    baseline = join(dir, 'agenttape/baseline.mjs'),
    candidate = join(dir, 'agenttape/candidate.mjs');
  run('record', baseline, a);
  await writeFile(
    candidate,
    (await readFile(candidate, 'utf8')).replace('Return JSON', 'Changed JSON'),
  );
  const result = run('verify', a, baseline, candidate);
  expect(result.status).toBe(2);
  expect(JSON.parse(result.stdout).diagnostic.field).toBe('/input/prompt');
});
it('records optional agent identity and preserves it through replay', async () => {
  await initProject(dir);
  const tape = join(dir, 'named.tape.jsonl');
  const baseline = join(dir, 'agenttape/baseline.mjs'),
    candidate = join(dir, 'agenttape/candidate.mjs');
  expect(run('record', baseline, tape, '--agent-name', 'repo-fixer').status).toBe(1);
  expect(JSON.parse((await readFile(tape, 'utf8')).split('\n')[0]).agentName).toBe('repo-fixer');
  expect(run('verify', tape, baseline, candidate).status).toBe(0);
});
it('records and verifies modules and tapes in paths with spaces and non-ASCII characters', async () => {
  const subDirName = 'café run';
  const baselineName = 'base line café.mjs';
  const candidateName = 'cand idate café.mjs';
  const tapeName = 'recorded case café.tape.jsonl';
  const workDir = join(dir, subDirName);
  const baseline = join(workDir, baselineName);
  const candidate = join(workDir, candidateName);
  const tape = join(workDir, tapeName);
  try {
    await mkdir(workDir, { recursive: true });
    await writeFile(
      baseline,
      "export async function run(session) {\n  const response = await session.wrapLlm('model.answer', () => '{\"answer\":42}')({prompt:'Return JSON'});\n  JSON.parse(response).answer.toUpperCase();\n}\n",
    );
    await writeFile(
      candidate,
      "export async function run(session) {\n  const response = await session.wrapLlm('model.answer', () => { throw new Error('Replay must freeze this call'); })({prompt:'Return JSON'});\n  String(JSON.parse(response).answer).toUpperCase();\n}\n",
    );
    const recorded = run('record', baseline, tape);
    expect(recorded.status).toBe(1);
    const expectedEntries = [baselineName, candidateName, tapeName].sort();
    expect((await readdir(workDir)).sort()).toEqual(expectedEntries);
    expect((await readdir(dir)).sort()).toEqual([subDirName]);
    const verified = run('verify', tape, baseline, candidate, '--match', 'strict');
    expect(verified.status).toBe(0);
    expect(JSON.parse(verified.stdout).verdict).toBe('fixed');
    expect((await readdir(workDir)).sort()).toEqual(expectedEntries);
    expect((await readdir(dir)).sort()).toEqual([subDirName]);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});
