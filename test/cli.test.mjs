import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const cli = resolve('packages/cli/bin/agenttape.js');
function run(...args) { return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' }); }

test('CLI capture, replay, verify, diff and stub have honest exit statuses', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'failure.tape.jsonl');
    const captured = run('record', 'examples/agent.mjs', tape);
    assert.equal(captured.status, 1, captured.stderr); assert.equal(JSON.parse(captured.stdout).calls, 1);
    assert.equal(run('record', 'examples/agent.mjs', tape).status, 2, 'never overwrite existing recordings');
    assert.equal(run('replay', tape, 'examples/agent.mjs').status, 1);
    const verified = run('verify', tape, 'examples/agent.mjs', 'examples/fixed.mjs');
    assert.equal(verified.status, 0, verified.stderr); assert.equal(JSON.parse(verified.stdout).verdict, 'fixed');
    assert.equal(run('verify', tape, 'examples/agent.mjs', 'examples/agent.mjs').status, 1);
    assert.equal(run('diff', tape, tape).status, 0);
    assert.equal(run('export-eval').status, 2);
    writeFileSync(tape, 'broken');
    const invalid = run('verify', tape, 'examples/agent.mjs', 'examples/fixed.mjs');
    assert.equal(invalid.status, 2); assert.equal(JSON.parse(invalid.stdout).verdict, 'cannot_reproduce');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('CLI cannot_judge prints the exact unrecorded call name even when caught', () => {
  const dir = mkdtempSync(resolve('.test-cli-'));
  try {
    const tape = join(dir, 'failure.tape.jsonl');
    run('record', 'examples/agent.mjs', tape);
    const candidate = join(dir, 'candidate.mjs');
    writeFileSync(candidate, `import { run as fixed } from '../examples/fixed.mjs';\nexport async function run(s) { await fixed(s); try { await s.wrapTool('mcp.exactMissingName', () => null)(null); } catch {} }`);
    const result = run('verify', tape, 'examples/agent.mjs', candidate);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(JSON.parse(result.stdout).callName, 'mcp.exactMissingName');
    assert.match(result.stdout, /cannot_judge/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('CLI rejects typo flags and counterfactual verification', () => {
  for (const args of [['replay', 'x', 'y', '--profile', 'strct'], ['verify', 'x', 'y', 'z', '--mode', 'counterfactual'], ['diff', 'x', 'y', '--unexpected', 'yes'], ['export-eval', 'extra']]) assert.equal(run(...args).status, 2);
  assert.match(execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' }), /strict/);
});
