#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { Session, readTape, record, traceDiff, verify, writeTape, type Orchestration, type Profile, type Outcome } from '@agenttape/core';

const usage = `agenttape — deterministic fix verification
  record <agent.mjs> <output.tape.jsonl>
  replay <tape> <agent.mjs> [--mode full|partial|counterfactual] [--profile strict|structural] [--overrides patches.json]
  verify <tape> <baseline.mjs> <candidate.mjs> [--profile strict|structural]
  diff <left.tape.jsonl> <right.tape.jsonl>
  export-eval
Agent modules export async function run(session). See docs/integration.md.
Exit codes: 0 success/fixed, 1 failure/difference, 2 cannot judge/reproduce or usage error.`;
async function load(path: string): Promise<Orchestration> {
  const module = await import(pathToFileURL(resolve(path)).href);
  if (typeof module.run !== 'function') throw new Error(`${path} must export run(session)`);
  return module.run as Orchestration;
}
const output = (value: unknown) => process.stdout.write(JSON.stringify(value, null, 2) + '\n');
async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help' || command === '-h' || !command) { console.log(usage); return; }
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    if (!['--mode', '--profile', '--overrides'].includes(arg) || flags.has(arg) || !args[i + 1] || args[i + 1]!.startsWith('--')) throw new Error('Invalid option: ' + arg);
    flags.set(arg, args[++i]!);
  }
  const counts: Record<string, number> = { record: 2, replay: 2, verify: 3, diff: 2, 'export-eval': 0 };
  if (!(command in counts) || positional.length !== counts[command]) throw new Error(usage);
  const allowed = command === 'replay' ? ['--mode', '--profile', '--overrides'] : command === 'verify' ? ['--profile'] : [];
  for (const key of flags.keys()) if (!allowed.includes(key)) throw new Error(`${key} is not supported for ${command}`);
  const profile = flags.get('--profile') ?? 'strict';
  if (profile !== 'strict' && profile !== 'structural') throw new Error('Invalid match profile');
  const [a, b, c] = positional as [string, string, string];
  if (command === 'record') {
    const tape = await record(await load(a)); await writeTape(b, tape);
    output({ path: b, calls: tape.calls.length, failure: tape.result.failure });
    process.exitCode = tape.result.failure ? 1 : 0;
  } else if (command === 'replay') {
    const mode = flags.get('--mode') ?? 'full';
    if (mode !== 'full' && mode !== 'partial' && mode !== 'counterfactual') throw new Error('Replay mode must be full, partial or counterfactual; use record for live capture');
    const overrides = flags.has('--overrides') ? JSON.parse(await readFile(flags.get('--overrides')!, 'utf8')) as Record<number, Outcome> : undefined;
    const session = new Session({ mode, tape: await readTape(a), profile, ...(overrides ? { overrides } : {}) });
    const result = await session.run(await load(b));
    output({ mode, profile, failure: result.tape.result.failure, remaining: result.remaining, violation: result.violation ? { callName: result.violation.callName, message: result.violation.message } : null });
    process.exitCode = result.violation ? 2 : result.remaining || result.tape.result.failure ? 1 : 0;
  } else if (command === 'verify') {
    // Classify an unreadable or unsealed baseline consistently with the SDK taxonomy.
    let tape;
    try { tape = await readTape(a); }
    catch (error) { output({ verdict: 'cannot_reproduce', message: String(error) }); process.exitCode = 2; return; }
    const result = await verify(tape, await load(b), await load(c), profile as Profile);
    output(result);
    process.exitCode = result.verdict === 'fixed' ? 0 : ['cannot_judge', 'cannot_reproduce'].includes(result.verdict) ? 2 : 1;
  } else if (command === 'diff') {
    const difference = traceDiff(await readTape(a), await readTape(b));
    output({ firstDivergence: difference }); process.exitCode = difference ? 1 : 0;
  } else {
    output({ status: 'not_implemented', spec: 'docs/export-eval.md', message: 'Bridge specification only; no eval export is produced in v1.' }); process.exitCode = 2;
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 2; });
