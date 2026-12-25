import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const baseline = process.argv[2];
if (!baseline)
  throw new Error('Usage: node benchmarks/compare.mjs <v0.1.1 core dist/index.js> [report.json]');
const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url));
function measure(module) {
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const child = spawnSync(process.execPath, [worker, resolve(module)], {
      encoding: 'utf8',
      timeout: 120000,
    });
    if (child.status !== 0) throw new Error(child.stderr);
    samples.push(JSON.parse(child.stdout));
  }
  const median = {};
  for (const key of Object.keys(samples[0]))
    median[key] = samples.map((s) => s[key]).sort((a, b) => a - b)[1];
  return { median, samples };
}
const report = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  method:
    '3 isolated processes per version; median. RSS is whole-worker high-water mark, not incremental heap. No live model calls.',
  baseline: measure(baseline),
  candidate: measure('packages/core/dist/index.js'),
};
const text = JSON.stringify(report, null, 2) + '\n';
if (process.argv[3]) await writeFile(process.argv[3], text);
console.log(text);
