import { it, expect } from 'vitest';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../packages/cli/bin/agenttape.js', import.meta.url));
const run = (args, cwd) =>
  spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 15000 });
const commands = [
  'record',
  'replay',
  'verify',
  'diff',
  'recover',
  'scrub',
  'archive',
  'restore',
  'init',
  'doctor',
  'export-eval',
];

it.each(commands)('%s accepts exact long and short help without operands', (command) => {
  const global = run(['--help']);
  expect(global.status).toBe(0);
  expect(global.stdout).toContain('agenttape — deterministic fix verification');
  for (const flag of ['--help', '-h']) {
    const result = run([command, flag]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(global.stdout);
    expect(result.stderr).toBe('');
  }
});

it('keeps unknown commands and malformed help invocations as usage errors', () => {
  for (const args of [
    ['not-a-command', '--help'],
    ['not-a-command', '-h'],
    ['verify', '--help', 'extra'],
    ['verify', '-h', 'extra'],
    ['record', '--help', '--debug'],
    ['record', '-h', '--debug'],
    ['record', '--not-an-option'],
  ]) {
    const result = run(args);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Next: npx agenttape --help');
  }
});

it('does not read, import or execute user operands while handling help', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agenttape-help-'));
  try {
    const module = `import { writeFileSync } from 'node:fs';
writeFileSync('imported.txt', 'sentinel imported');
export async function run() { writeFileSync('ran.txt', 'sentinel ran'); }
`;
    // If -h is mistakenly parsed as a record operand it names a real ESM module.
    await writeFile(join(dir, '-h'), module);
    await writeFile(join(dir, 'sentinel.mjs'), module);
    for (const args of [
      ['record', '-h', 'output.tape.jsonl'],
      ['record', '--help', 'sentinel.mjs', 'output.tape.jsonl'],
      ['record', 'sentinel.mjs', 'output.tape.jsonl', '-h'],
    ]) {
      const result = run(args, dir);
      expect((await readdir(dir)).sort()).toEqual(['-h', 'sentinel.mjs']);
      expect(result.status).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('Invalid option:');
    }
    for (const command of ['record', 'verify']) {
      for (const flag of ['--help', '-h']) {
        const result = run([command, flag], dir);
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('agenttape — deterministic fix verification');
        expect(result.stderr).toBe('');
      }
    }
    expect((await readdir(dir)).sort()).toEqual(['-h', 'sentinel.mjs']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
