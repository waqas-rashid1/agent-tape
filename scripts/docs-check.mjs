import { checkLandingContract } from './docs-policy.mjs';
import { readdir, readFile, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const directories = ['docs', 'packages', '.github', 'benchmarks'];
const rootFiles = [
  'README.md',
  'ROADMAP.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'SUPPORT.md',
  'CHANGELOG.md',
  'CODE_OF_CONDUCT.md',
];
const skippedDirs = new Set(['dist', 'node_modules', 'work', '.git']);
const compareNames = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export async function collectMarkdownFiles(root = process.cwd()) {
  const seen = new Set(rootFiles);
  const files = [...rootFiles];
  async function walk(directory) {
    const entries = (await readdir(resolve(root, directory), { withFileTypes: true })).sort(
      (a, b) => compareNames(a.name, b.name),
    );
    for (const entry of entries) {
      if (skippedDirs.has(entry.name)) continue;
      const path = directory + '/' + entry.name;
      if (entry.isDirectory()) await walk(path);
      else if (entry.name.endsWith('.md') && !seen.has(path)) {
        seen.add(path);
        files.push(path);
      }
    }
  }
  for (const directory of directories) await walk(directory);
  return files;
}
export async function checkDocs(root = process.cwd()) {
  const files = await collectMarkdownFiles(root);
  for (const file of files) {
    const fullPath = resolve(root, file);
    const content = await readFile(fullPath, 'utf8');
    checkLandingContract(file, content);
    for (const match of content.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1].split('#')[0];
      if (!target || /^(?:[a-z]+:|\/)/i.test(target)) continue;
      try {
        await access(resolve(dirname(fullPath), decodeURIComponent(target)));
      } catch {
        throw new Error(`Broken local link in ${file}: ${target}`);
      }
    }
  }
  return files;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = await checkDocs();
  console.log(
    `Checked release/storage claims and local links in ${files.length} Markdown documents.`,
  );
}
