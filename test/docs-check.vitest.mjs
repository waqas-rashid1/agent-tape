import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkDocs, collectMarkdownFiles } from '../scripts/docs-check.mjs';

const rootFiles = [
  'README.md',
  'ROADMAP.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'SUPPORT.md',
  'CHANGELOG.md',
  'CODE_OF_CONDUCT.md',
];
const dirs = ['docs', 'packages', '.github', 'benchmarks'];

async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), 'agenttape-docs-check-'));
  for (const dir of dirs) await mkdir(join(root, dir), { recursive: true });
  for (const file of rootFiles) await writeFile(join(root, file), '');
  return root;
}

it('checks links in benchmarks Markdown and CODE_OF_CONDUCT.md and skips ignored dirs', async () => {
  const root = await makeFixture();
  try {
    await mkdir(join(root, 'benchmarks/work'), { recursive: true });
    await mkdir(join(root, 'benchmarks/node_modules'), { recursive: true });
    await mkdir(join(root, 'benchmarks/dist'), { recursive: true });
    await writeFile(join(root, 'benchmarks/README.md'), '[Root](../README.md)\n');
    await writeFile(join(root, 'benchmarks/a.md'), '[Guide](../docs/guide.md)\n');
    await writeFile(join(root, 'benchmarks/work/ignored.md'), '[Bad](./missing.md)\n');
    await writeFile(join(root, 'benchmarks/node_modules/ignored.md'), '[Bad](./missing.md)\n');
    await writeFile(join(root, 'benchmarks/dist/ignored.md'), '[Bad](./missing.md)\n');
    await writeFile(join(root, 'docs/guide.md'), '# Guide\n');
    await writeFile(join(root, 'CODE_OF_CONDUCT.md'), '[Security](SECURITY.md)\n');

    const files = await collectMarkdownFiles(root);
    expect(files).toContain('CODE_OF_CONDUCT.md');
    expect(files).toContain('benchmarks/README.md');
    expect(files).toContain('benchmarks/a.md');
    expect(files.indexOf('benchmarks/README.md')).toBeLessThan(files.indexOf('benchmarks/a.md'));
    expect(new Set(files).size).toBe(files.length);
    expect(files.some((f) => f.includes('ignored.md'))).toBe(false);

    await expect(checkDocs(root)).resolves.toEqual(files);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each([
  [
    'benchmarks/README.md',
    '[Missing](./nope.md)\n',
    'Broken local link in benchmarks/README.md: ./nope.md',
  ],
  [
    'CODE_OF_CONDUCT.md',
    '[Missing](nope.md)\n',
    'Broken local link in CODE_OF_CONDUCT.md: nope.md',
  ],
])('fails on a broken local link in %s', async (file, content, message) => {
  const root = await makeFixture();
  try {
    await writeFile(join(root, file), content);
    await expect(checkDocs(root)).rejects.toThrow(message);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
