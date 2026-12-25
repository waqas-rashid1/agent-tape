import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { npm } from './npm-command.mjs';
import { packResults } from './pack-result.mjs';
const directory = await mkdtemp(join(tmpdir(), 'agenttape-consumer-'));
try {
  const packages = packResults(
    npm([
      'pack',
      '--workspace',
      '@agent-tape/core',
      '--workspace',
      '@agent-tape/cli',
      '--pack-destination',
      directory,
      '--json',
    ]),
  );
  for (const entry of packages) {
    for (const required of ['README.md', 'LICENSE', 'dist/index.js', 'dist/index.d.ts'])
      if (!entry.files.some((file) => file.path === required))
        throw new Error(`${entry.name} is missing ${required}`);
    if (
      entry.files.some((file) => file.path.endsWith('.tape.jsonl') || file.path.startsWith('work/'))
    )
      throw new Error('Private artifact in package');
  }
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({ private: true, type: 'module' }),
  );
  npm(
    [
      'install',
      '--ignore-scripts',
      '--offline',
      '--no-audit',
      '--no-fund',
      ...packages.map((entry) => join(directory, entry.filename)),
    ],
    { cwd: directory },
  );
  const source = `import { record, verify } from '@agent-tape/core';
const baseline = async s => { await s.wrapTool('read', () => 'frozen')(null); throw new Error('broken'); };
const candidate = async s => { await s.wrapTool('read', () => { throw new Error('live callback executed'); })(null); };
const result = await verify(await record(baseline), baseline, candidate);
if (result.verdict !== 'fixed') throw new Error(JSON.stringify(result));`;
  await writeFile(join(directory, 'consumer.mjs'), source);
  function node(args, expected = 0) {
    const result = spawnSync(process.execPath, args, {
      cwd: directory,
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (result.error) throw result.error;
    if (result.status !== expected) throw new Error(result.stderr + result.stdout);
    return result.stdout;
  }
  node(['consumer.mjs']);
  const cli = join(directory, 'node_modules/@agent-tape/cli/bin/agenttape.js');
  const manifest = JSON.parse(await readFile('packages/cli/package.json', 'utf8'));
  if (
    npm(['exec', '--offline', '--', 'agenttape', '--version'], { cwd: directory }).trim() !==
    manifest.version
  )
    throw new Error('Installed agenttape binary does not resolve through npm exec');
  if (node([cli, '--version']).trim() !== manifest.version)
    throw new Error('Installed CLI version mismatch');
  const input = await readFile('examples/agent.mjs', 'utf8');
  await writeFile(join(directory, 'baseline.mjs'), input);
  await writeFile(join(directory, 'candidate.mjs'), await readFile('examples/fixed.mjs', 'utf8'));
  node([cli, 'record', 'baseline.mjs', 'failure.tape.jsonl'], 1);
  const verdict = JSON.parse(
    node([cli, 'verify', 'failure.tape.jsonl', 'baseline.mjs', 'candidate.mjs']),
  );
  if (verdict.verdict !== 'fixed') throw new Error('Installed CLI could not verify');
  const types = `import { record, verify, FileSession, verifyFile, streamLlm, parallelCalls, FileOverlay, openAiChat, anthropicMessages, type BoundarySession, type Session } from '@agent-tape/core';
interface ModelRequest { model: string; messages: {role: string; content: string}[] }
interface ModelResponse { id: string }
declare const chatClient: { chat: { completions: { create(request: ModelRequest): Promise<ModelResponse> } } };
declare const messageClient: { messages: { create(request: ModelRequest & {max_tokens: number}): PromiseLike<ModelResponse> } };
const run = async (session: Session) => { await session.wrapTool('test', (input: { value: string }) => input.value)({ value: 'ok' }); };
await verify(await record(run), run, run);
const fileRun = async (session: BoundarySession) => {
  const chat = openAiChat(session, chatClient);
  (await chat({model:'test',messages:[]})).id.toUpperCase();
  // @ts-expect-error Provider request requirements must survive the adapter.
  await chat({messages:[]});
  const messages = anthropicMessages(session, messageClient);
  (await messages({model:'test',messages:[],max_tokens:10})).id.toUpperCase();
  // @ts-expect-error Required token limit must survive the adapter.
  await messages({model:'test',messages:[]});
  const files = new FileOverlay().bind(session);
  await files.write('test.txt', 'ok');
  const tasks = [{name:'read',input:{id:1},run:async(input:{id:number})=>input.id}];
  await parallelCalls(session, 'tool', 'group', tasks);
  for await (const chunk of streamLlm(session,'model',{prompt:'test'},async function*(){yield 'text';})) { chunk.toUpperCase(); }
};
void (() => verifyFile('test.tape.jsonl',fileRun,fileRun));
void (() => FileSession.replay('test.tape.jsonl'));`;
  await writeFile(join(directory, 'consumer.mts'), types);
  node([
    resolve('node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--target',
    'ES2022',
    'consumer.mts',
  ]);
  console.log(
    'Packed SDK, TypeScript declarations and isolated CLI verified in a clean, offline consumer project.',
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
