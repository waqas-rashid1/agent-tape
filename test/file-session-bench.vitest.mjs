import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const script = fileURLToPath(new URL('../benchmarks/file-session.mjs', import.meta.url));
const run = (args, tempDir) =>
  spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    timeout: 15000,
    env: tempDir ? { ...process.env, TMPDIR: tempDir, TEMP: tempDir, TMP: tempDir } : process.env,
  });

it('prints usage for --help and -h without creating a temp directory', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agenttape-file-bench-help-'));
  try {
    for (const flag of ['--help', '-h']) {
      const result = run([flag], dir);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).toBe('');
      expect(result.stdout).toContain('Usage:');
      expect(result.stdout).toContain('70 MiB');
      expect(result.stdout).toContain('1–500 MiB');
    }
    expect(await readdir(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it.each(['0', '501', '1.5', 'abc', '--unknown'])('rejects invalid size: %s', async (arg) => {
  const dir = await mkdtemp(join(tmpdir(), 'agenttape-file-bench-invalid-'));
  try {
    const result = run([arg], dir);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Choose 1–500 MiB');
    expect(await readdir(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
