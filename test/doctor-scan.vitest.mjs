import { it, expect } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { doctor } from '../packages/cli/dist/onboarding.js';

const cli = fileURLToPath(new URL('../packages/cli/bin/agenttape.js', import.meta.url));
const includedWarning = { file: 'src/agent.ts', line: 2 };

async function checkedReport(dir) {
  const report = await doctor(dir);
  const result = spawnSync(process.execPath, [cli, 'doctor', dir], {
    encoding: 'utf8',
    timeout: 15000,
  });
  if (result.error) throw result.error;
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual(report);
  return report;
}

async function writeIncludedSource(dir) {
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'src', 'agent.ts'), "// Synthetic source\nfetch('/included');\n");
}

function warningLocations(report) {
  return report.warnings.map(({ file, line }) => ({ file, line }));
}

it('doctor excludes build, dependency and work directories from warnings and workspace hashes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agenttape-doctor-excluded-'));
  try {
    await writeIncludedSource(dir);
    const baseline = await checkedReport(dir);
    expect(baseline.filesScanned).toBe(1);
    expect(baseline.scanTruncated).toBe(false);
    expect(warningLocations(baseline)).toEqual([includedWarning]);
    for (const folder of ['node_modules', 'dist', 'work']) {
      await mkdir(join(dir, folder, 'nested'), { recursive: true });
      await writeFile(join(dir, folder, 'nested', 'ignored.js'), "fetch('/ignored');\n");
    }
    const excluded = await checkedReport(dir);
    expect(excluded.filesScanned).toBe(1);
    expect(excluded.scanTruncated).toBe(false);
    expect(excluded.warnings).toEqual(baseline.warnings);
    expect(excluded.workspaceHash).toBe(baseline.workspaceHash);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('doctor reports truncation above the per-file limit without hashing or scanning the oversized source', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agenttape-doctor-size-'));
  try {
    await writeIncludedSource(dir);
    const baseline = await checkedReport(dir);
    expect(baseline.filesScanned).toBe(1);
    expect(baseline.scanTruncated).toBe(false);
    expect(warningLocations(baseline)).toEqual([includedWarning]);

    const prefix = "fetch('/boundary');\n//";
    const limit = 1024 * 1024;
    const atLimit = prefix.padEnd(limit, 'x');
    const candidate = join(dir, 'limit.ts');
    await writeFile(candidate, atLimit);
    const exact = await checkedReport(dir);
    expect(exact.filesScanned).toBe(2);
    expect(exact.scanTruncated).toBe(false);
    expect(warningLocations(exact)).toEqual([{ file: 'limit.ts', line: 1 }, includedWarning]);
    expect(exact.workspaceHash).not.toBe(baseline.workspaceHash);

    await writeFile(candidate, atLimit + 'x');
    const oversized = await checkedReport(dir);
    expect(oversized.scanTruncated).toBe(true);
    expect(oversized.filesScanned).toBe(1);
    expect(oversized.warnings).toEqual(baseline.warnings);
    expect(oversized.workspaceHash).toBe(baseline.workspaceHash);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
