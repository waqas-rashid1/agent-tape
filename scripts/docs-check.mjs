import { readdir, readFile, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
const directories = ['docs', 'packages', '.github'];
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
const stalePublishedClaims = [
  ['README.md', /Version 0\.1\.1[\s\S]{0,80}published on GitHub and npm/],
  ['README.md', /npm install --save-exact @agent-tape\/core@0\.1\.1/],
  ['docs/getting-started.md', /@agent-tape\/core@0\.1\.1 @agent-tape\/cli@0\.1\.1/],
  ['docs/getting-started.md', /v0\.2\.0, unreleased/],
  ['packages/cli/README.md', /v0\.2\.0 is not yet published/],
  ['ROADMAP.md', /v0\.2\.0 upgrade remains unreleased/],
];
for (const [file, pattern] of stalePublishedClaims) {
  const content = await readFile(file, 'utf8');
  if (pattern.test(content)) {
    throw new Error(`Stale published-version claim in ${file}`);
  }
}
console.log(`Checked local links in ${files.length} Markdown documents.`);
