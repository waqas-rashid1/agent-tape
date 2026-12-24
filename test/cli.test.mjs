import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const cli = resolve('packages/cli/bin/agenttape.js');
function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    maxBuffer: 2 * 1024 * 1024,
  });
}

test('CLI capture, replay, verify, diff and stub have honest exit statuses', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'failure.tape.jsonl');
    const captured = run('record', 'examples/agent.mjs', tape);
    assert.equal(captured.status, 1, captured.stderr);
    assert.equal(JSON.parse(captured.stdout).calls, 1);
    assert.equal(
      run('record', 'examples/agent.mjs', tape).status,
      2,
      'never overwrite existing recordings',
    );
    assert.equal(run('replay', tape, 'examples/agent.mjs').status, 1);
    const verified = run('verify', tape, 'examples/agent.mjs', 'examples/fixed.mjs');
    assert.equal(verified.status, 0, verified.stderr);
    assert.equal(JSON.parse(verified.stdout).verdict, 'fixed');
    assert.equal(run('verify', tape, 'examples/agent.mjs', 'examples/agent.mjs').status, 1);
    assert.equal(run('diff', tape, tape).status, 0);
    assert.equal(run('export-eval').status, 2);
    writeFileSync(tape, 'broken');
    const invalid = run('verify', tape, 'examples/agent.mjs', 'examples/fixed.mjs');
    assert.equal(invalid.status, 2);
    assert.equal(JSON.parse(invalid.stdout).verdict, 'cannot_reproduce');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('CLI cannot_judge prints the exact unrecorded call name even when caught', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'failure.tape.jsonl');
    run('record', 'examples/agent.mjs', tape);
    const candidate = join(dir, 'candidate.mjs');
    writeFileSync(
      candidate,
      `import { run as fixed } from '../examples/fixed.mjs';\nexport async function run(s) { await fixed(s); try { await s.wrapTool('mcp.exactMissingName', () => null)(null); } catch {} }`,
    );
    const result = run('verify', tape, 'examples/agent.mjs', candidate);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(JSON.parse(result.stdout).callName, 'mcp.exactMissingName');
    assert.match(result.stdout, /cannot_judge/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('CLI rejects typo flags and counterfactual verification', () => {
  for (const args of [
    ['replay', 'x', 'y', '--profile', 'strct'],
    ['verify', 'x', 'y', 'z', '--mode', 'counterfactual'],
    ['diff', 'x', 'y', '--unexpected', 'yes'],
    ['export-eval', 'extra'],
  ])
    assert.equal(run(...args).status, 2);
  assert.match(execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' }), /strict/);
});

test('CLI isolates module state even when baseline and candidate refer to the same file', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const module = join(dir, 'stateful.mjs');
    writeFileSync(
      module,
      `let ran = false; export async function run(s) { await s.wrapTool('read', () => null)(null); if (!ran) { ran = true; throw new Error('baseline'); } }`,
    );
    const tape = join(dir, 'failure.tape.jsonl');
    assert.equal(run('record', module, tape).status, 1);
    const result = run('verify', tape, module, module);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(JSON.parse(result.stdout).verdict, 'still_failing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('CLI keeps agent logs out of JSON output and reports import failures conservatively', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const module = join(dir, 'logging.mjs');
    writeFileSync(
      module,
      `export async function run() { console.log('agent log'); throw new Error('baseline'); }`,
    );
    const tape = join(dir, 'failure.tape.jsonl');
    const captured = run('record', module, tape);
    assert.equal(captured.status, 1);
    assert.ok(JSON.parse(captured.stdout).failure);
    assert.match(captured.stderr, /agent log/);
    assert.equal(
      JSON.parse(run('verify', tape, 'missing.mjs', module).stdout).verdict,
      'cannot_reproduce',
    );
    assert.equal(
      JSON.parse(run('verify', tape, module, 'missing.mjs').stdout).verdict,
      'cannot_judge',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('CLI times out a stalled candidate and rejects invalid timeout values', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'failure.tape.jsonl');
    run('record', 'examples/agent.mjs', tape);
    const module = join(dir, 'stall.mjs');
    writeFileSync(module, `export async function run() { while (true) {} }`);
    const result = run('verify', tape, 'examples/agent.mjs', module, '--timeout-ms', '2000');
    assert.equal(result.status, 2);
    assert.equal(JSON.parse(result.stdout).verdict, 'cannot_judge');
    assert.match(JSON.parse(result.stdout).message, /timeout/);
    for (const value of ['0', '-1', 'NaN', 'Infinity', '1e5', '3600001'])
      assert.equal(run('record', module, tape, '--timeout-ms', value).status, 2);
    assert.equal(
      run('replay', tape, module, '--mode', 'counterfactual', '--overrides', 'missing.json').status,
      2,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI refuses existing destinations before running live side effects', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'exists.tape.jsonl');
    writeFileSync(tape, 'existing');
    const module = join(dir, 'side-effect.mjs');
    writeFileSync(
      module,
      `export async function run() { console.error('SHOULD_NOT_EXECUTE'); throw new Error('failure'); }`,
    );
    const result = run('record', module, tape);
    assert.equal(result.status, 2);
    assert.doesNotMatch(result.stderr, /SHOULD_NOT_EXECUTE/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI rejects workers that flood logs or exit before returning evidence', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'failure.tape.jsonl');
    assert.equal(run('record', 'examples/agent.mjs', tape).status, 1);
    const flood = join(dir, 'flood.mjs');
    writeFileSync(
      flood,
      `export async function run() { for (let i=0;i<20;i++) console.log('x'.repeat(100000)); await new Promise(r => setTimeout(r, 5000)); }`,
    );
    const result = run('verify', tape, 'examples/agent.mjs', flood);
    assert.equal(result.status, 2);
    assert.equal(JSON.parse(result.stdout).verdict, 'cannot_judge');
    assert.match(JSON.parse(result.stdout).message, /log/);
    const exits = join(dir, 'exit.mjs');
    writeFileSync(exits, 'export async function run() { process.exit(0); }');
    const exited = run('verify', tape, 'examples/agent.mjs', exits);
    assert.equal(exited.status, 2);
    assert.equal(JSON.parse(exited.stdout).verdict, 'cannot_judge');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
