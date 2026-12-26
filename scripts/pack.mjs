import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { npm } from './npm-command.mjs';
import { packResults } from './pack-result.mjs';
await mkdir('artifacts', { recursive: true });
const packages = packResults(
  npm([
    'pack',
    '--workspace',
    '@agent-tape/core',
    '--workspace',
    '@agent-tape/cli',
    '--pack-destination',
    'artifacts',
    '--json',
  ]),
);
const checksums = [];
for (const entry of packages) {
  const buffer = await readFile(join('artifacts', entry.filename));
  checksums.push(`${createHash('sha256').update(buffer).digest('hex')}  ${entry.filename}`);
  console.log(join('artifacts', entry.filename));
}
await writeFile('artifacts/SHA256SUMS', checksums.join('\n') + '\n');
