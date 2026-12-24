import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const exec = promisify(execFile);

// Logical paths remain portable in the tape. Physical temp paths stay inside live callbacks.
export function workflow(fixed) {
  return async function run(session) {
    let physicalDirectory;
    const prepare = session.wrapFs('fs.prepare-repository', async ({ source }) => {
      physicalDirectory = await import('node:fs/promises').then((fs) =>
        fs.mkdtemp(join(tmpdir(), 'agenttape-example-')),
      );
      await mkdir(join(physicalDirectory, 'src'));
      await writeFile(join(physicalDirectory, 'package.json'), '{"type":"module"}');
      await writeFile(join(physicalDirectory, 'src', 'add.js'), source);
      await writeFile(
        join(physicalDirectory, 'add.test.js'),
        `import { test } from 'node:test'; import assert from 'node:assert/strict'; import { add } from './src/add.js'; test('adds', () => assert.equal(add(2, 3), 5));`,
      );
      return { repository: 'fixture' };
    });
    const git = session.wrapGit('git.initialize', async () => {
      await exec('git', ['init', '--quiet'], { cwd: physicalDirectory });
      const { stdout } = await exec('git', ['status', '--porcelain'], { cwd: physicalDirectory });
      return {
        paths: stdout
          .trim()
          .split('\n')
          .map((line) => line.trim())
          .sort(),
      };
    });
    const tests = session.wrapShell('shell.node-test', async () => {
      try {
        const { stdout, stderr } = await exec(process.execPath, ['--test', '--test-reporter=tap'], {
          cwd: physicalDirectory,
          timeout: 10_000,
          maxBuffer: 1024 * 1024,
        });
        return { stdout, stderr, exitCode: 0 };
      } catch (error) {
        return {
          stdout: String(error.stdout ?? ''),
          stderr: String(error.stderr ?? ''),
          exitCode: typeof error.code === 'number' ? error.code : 1,
        };
      }
    });
    const cleanup = session.wrapFs('fs.cleanup-repository', async () => {
      await rm(physicalDirectory, { recursive: true, force: true });
      return null;
    });
    await prepare({ source: 'export const add = (a, b) => a + b;\n' });
    let result;
    try {
      await git({ repository: 'fixture' });
      result = await tests({
        command: 'node',
        args: ['--test', '--test-reporter=tap'],
        repository: 'fixture',
      });
    } finally {
      await cleanup({ repository: 'fixture' });
    }
    if (result.exitCode !== 0) throw new Error('Repository tests failed');
    // Baseline orchestrator expects a JSON reporter, but the wrapped command returns TAP.
    // The fix reads the actual TAP contract; test output itself remains frozen.
    if (fixed) {
      if (!/^# pass 1$/m.test(result.stdout)) throw new Error('Expected one passing test');
    } else JSON.parse(result.stdout);
  };
}
