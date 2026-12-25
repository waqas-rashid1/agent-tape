import { readdir, readFile, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
const directories = ['docs', 'packages', '.github'];
const versions = JSON.parse(await readFile('docs/versions.json', 'utf8'));
const sourceVersion = JSON.parse(await readFile('package.json', 'utf8')).version;
if (versions.source !== sourceVersion) throw new Error('Source documentation version mismatch');
const files = [
  'README.md',
  'ROADMAP.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'SUPPORT.md',
  'CHANGELOG.md',
];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['dist', 'node_modules'].includes(entry.name)) continue;
    const path = directory + '/' + entry.name;
    if (entry.isDirectory()) await walk(path);
    else if (entry.name.endsWith('.md')) files.push(path);
  }
}
for (const directory of directories) await walk(directory);
for (const file of files) {
  const content = await readFile(file, 'utf8');
  // Historical release notes and benchmark reports intentionally retain historical versions.
  if (
    [
      'README.md',
      'docs/getting-started.md',
      'packages/core/README.md',
      'packages/cli/README.md',
      'ROADMAP.md',
      'SECURITY.md',
    ].includes(file)
  ) {
    for (const match of content.matchAll(/@agent-tape\/(?:core|cli)@(\d+\.\d+\.\d+)/g))
      if (match[1] !== versions.published)
        throw new Error(`Stale installation version in ${file}: ${match[1]}`);
    const escaped = versions.published.replaceAll('.', '\\.');
    if (new RegExp(`v?${escaped}[^\\n]{0,70}(?:unreleased|not yet published)`, 'i').test(content))
      throw new Error(`Published version described as unreleased in ${file}`);
  }
  for (const match of content.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = match[1].split('#')[0];
    if (!target || /^(?:[a-z]+:|\/)/i.test(target)) continue;
    try {
      await access(resolve(dirname(file), decodeURIComponent(target)));
    } catch {
      throw new Error(`Broken local link in ${file}: ${target}`);
    }
  }
}
console.log(`Checked local links in ${files.length} Markdown documents.`);
