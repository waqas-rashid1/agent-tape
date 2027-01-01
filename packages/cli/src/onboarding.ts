import { open, mkdir, lstat, readdir, readFile, unlink } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
const exec = promisify(execFile);
const templates: Record<string, string> = {
  'agenttape.config.json':
    JSON.stringify(
      {
        baseline: 'agenttape/baseline.mjs',
        candidate: 'agenttape/candidate.mjs',
        tape: 'agenttape/failure.tape.jsonl',
        match: 'strict',
        note: 'Reference configuration for these generated commands; CLI flags are explicit.',
      },
      null,
      2,
    ) + '\n',
  'agenttape/baseline.mjs': `export async function run(session) {\n  const response = await session.wrapLlm('model.answer', () => '{"answer":42}')({prompt:'Return JSON'});\n  JSON.parse(response).answer.toUpperCase();\n}\n`,
  'agenttape/candidate.mjs': `export async function run(session) {\n  const response = await session.wrapLlm('model.answer', () => { throw new Error('Replay must freeze this call'); })({prompt:'Return JSON'});\n  String(JSON.parse(response).answer).toUpperCase();\n}\n`,
  'agenttape/replay.vitest.mjs': `import { it, expect } from 'vitest';\nimport { record, verify } from '@agent-tape/core';\nimport { run as baseline } from './baseline.mjs';\nimport { run as candidate } from './candidate.mjs';\nit('verifies the parser fix', async () => {\n  expect((await verify(await record(baseline), baseline, candidate)).verdict).toBe('fixed');\n});\n`,
  '.github/workflows/agenttape.yml': `name: AgentTape replay\non: [push, pull_request]\npermissions:\n  contents: read\njobs:\n  replay:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with:\n          node-version: 22\n      - run: npm ci --ignore-scripts\n      - name: Record intentional fixture failure\n        shell: bash\n        run: |\n          set +e\n          npx --no-install agenttape record agenttape/baseline.mjs agenttape/failure.tape.jsonl\n          status=$?\n          test "$status" -eq 1\n      - run: npx --no-install agenttape verify agenttape/failure.tape.jsonl agenttape/baseline.mjs agenttape/candidate.mjs\n`,
};
export async function initProject(directory: string): Promise<{ files: string[]; next: string[] }> {
  const root = resolve(directory);
  await mkdir(root, { recursive: true });
  // Reject symlink parents, including the target root, before creating files.
  for (const name of Object.keys(templates)) {
    let current = root;
    if ((await lstat(root)).isSymbolicLink()) throw new Error('Refusing symlink project directory');
    for (const part of name.split('/')) {
      current = join(current, part);
      try {
        const stat = await lstat(current);
        if (stat.isSymbolicLink() || current === join(root, name))
          throw new Error('Refusing existing scaffold path: ' + current);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
  }
  const created: string[] = [];
  try {
    for (const [name, content] of Object.entries(templates)) {
      const path = join(root, name);
      await mkdir(resolve(path, '..'), { recursive: true });
      const handle = await open(path, 'wx', 0o600);
      created.push(path);
      try {
        await handle.writeFile(content);
      } finally {
        await handle.close();
      }
    }
  } catch (e) {
    for (const path of created) await unlink(path);
    throw e;
  }
  return {
    files: created,
    next: [
      'Install @agent-tape/core and @agent-tape/cli, then commit package-lock.json.',
      'npx --no-install agenttape record agenttape/baseline.mjs agenttape/failure.tape.jsonl (expected exit 1)',
      'npx --no-install agenttape verify agenttape/failure.tape.jsonl agenttape/baseline.mjs agenttape/candidate.mjs',
      'Optional: install Vitest and include agenttape/replay.vitest.mjs in your test configuration.',
    ],
  };
}
export async function doctor(directory: string) {
  const root = resolve(directory),
    warnings: { file: string; line: number; message: string }[] = [],
    hash = createHash('sha256');
  let files = 0,
    bytes = 0,
    truncated = false;
  async function walk(directory: string): Promise<void> {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name, 'en'),
    )) {
      if (
        ['node_modules', '.git', 'dist', 'coverage', 'work', '.next'].includes(entry.name) ||
        entry.isSymbolicLink()
      )
        continue;
      const path = join(directory, entry.name),
        name = relative(root, path).replaceAll('\\', '/');
      if (entry.isDirectory()) {
        await walk(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const stat = await lstat(path);
      if (name.endsWith('.tape.jsonl') && process.platform !== 'win32' && stat.mode & 0o077)
        warnings.push({
          file: name,
          line: 1,
          message: 'Tape is readable by other users; run chmod 600 on this file.',
        });
      if (!/\.(?:[cm]?[jt]sx?|json)$/.test(name)) continue;
      if (stat.size > 1024 * 1024 || bytes + stat.size > 16 * 1024 * 1024 || files >= 2000) {
        truncated = true;
        continue;
      }
      const data = await readFile(path, 'utf8');
      bytes += Buffer.byteLength(data);
      files++;
      hash.update(JSON.stringify([name, data]));
      data.split('\n').forEach((line, i) => {
        if (/(?:node:)?child_process|\bfetch\s*\(/.test(line))
          warnings.push({
            file: name,
            line: i + 1,
            message:
              'Potential unwrapped I/O: inspect this call and place external effects inside a session wrapper.',
          });
      });
    }
  }
  await walk(root);
  let gitSha: string | null = null;
  try {
    gitSha = (
      await exec('git', ['-C', root, 'rev-parse', 'HEAD'], { timeout: 5000 })
    ).stdout.trim();
  } catch {
    /* report unavailable */
  }
  const nodeSupported = [22, 24].includes(Number(process.versions.node.split('.')[0]));
  return {
    node: process.versions.node,
    nodeSupported,
    gitSha,
    workspaceHash: hash.digest('hex'),
    filesScanned: files,
    scanTruncated: truncated,
    warnings,
    note: 'Heuristic source scan, not a proof that all I/O is wrapped. Workspace hash covers scanned files only; no environment values are read.',
  };
}
