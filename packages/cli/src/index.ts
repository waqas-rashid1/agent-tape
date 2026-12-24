#!/usr/bin/env node
import { readFile, lstat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  judgeBaseline,
  judgeCandidate,
  readTape,
  traceDiff,
  writeTape,
  type VerdictResult,
  type Run,
} from '@agent-tape/core';
import { execute } from './runner.js';

const usage = `agenttape — deterministic fix verification
  record <agent.mjs> <output.tape.jsonl> [--timeout-ms 60000]
  replay <tape> <agent.mjs> [--mode full|partial|counterfactual] [--profile strict|structural] [--overrides patches.json] [--timeout-ms 60000]
  verify <tape> <baseline.mjs> <candidate.mjs> [--profile strict|structural] [--timeout-ms 60000]
  diff <left.tape.jsonl> <right.tape.jsonl>
  export-eval
  --version
Agent modules export async function run(session). Each run uses a separate process.
Exit codes: 0 success/fixed, 1 failure/difference, 2 cannot judge/reproduce or usage error.`;
const output = (value: unknown) => process.stdout.write(JSON.stringify(value, null, 2) + '\n');
function verdict(result: VerdictResult) {
  output(result);
  process.exitCode =
    result.verdict === 'fixed'
      ? 0
      : ['cannot_judge', 'cannot_reproduce'].includes(result.verdict)
        ? 2
        : 1;
}
async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help' || command === '-h' || !command) {
    console.log(usage);
    return;
  }
  if (command === '--version' && !args.length) {
    console.log(createRequire(import.meta.url)('../package.json').version);
    return;
  }
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    if (
      !['--mode', '--profile', '--overrides', '--timeout-ms'].includes(arg) ||
      flags.has(arg) ||
      !args[i + 1] ||
      args[i + 1]!.startsWith('--')
    )
      throw new Error('Invalid option: ' + arg);
    flags.set(arg, args[++i]!);
  }
  const counts: Record<string, number> = {
    record: 2,
    replay: 2,
    verify: 3,
    diff: 2,
    'export-eval': 0,
  };
  if (!Object.hasOwn(counts, command) || positional.length !== counts[command])
    throw new Error(usage);
  const allowed =
    command === 'replay'
      ? ['--mode', '--profile', '--overrides', '--timeout-ms']
      : command === 'verify'
        ? ['--profile', '--timeout-ms']
        : command === 'record'
          ? ['--timeout-ms']
          : [];
  for (const key of flags.keys())
    if (!allowed.includes(key)) throw new Error(`${key} is not supported for ${command}`);
  const profile = flags.get('--profile') ?? 'strict';
  if (profile !== 'strict' && profile !== 'structural') throw new Error('Invalid match profile');
  const timeoutString = flags.get('--timeout-ms') ?? '60000';
  const timeoutMs = Number(timeoutString);
  if (
    !/^\d+$/.test(timeoutString) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 3_600_000
  )
    throw new Error('timeout-ms must be an integer from 1 to 3600000');
  const [a, b, c] = positional as [string, string, string];
  if (command === 'record') {
    if (!b.endsWith('.tape.jsonl')) throw new Error('Tape path must end in .tape.jsonl');
    try {
      await lstat(b);
      throw new Error('Refusing existing tape path: ' + b);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const result = await execute({ module: a, mode: 'live', profile }, timeoutMs);
    if (!result.ok || !result.tape) throw new Error(result.error ?? 'Worker returned no tape');
    await writeTape(b, result.tape);
    output({ path: b, calls: result.tape.calls.length, failure: result.tape.result.failure });
    process.exitCode = result.tape.result.failure ? 1 : 0;
  } else if (command === 'replay') {
    const mode = flags.get('--mode') ?? 'full';
    if (mode !== 'full' && mode !== 'partial' && mode !== 'counterfactual')
      throw new Error(
        'Replay mode must be full, partial or counterfactual; use record for live capture',
      );
    const overrides = flags.has('--overrides')
      ? JSON.parse(await readFile(flags.get('--overrides')!, 'utf8'))
      : undefined;
    if (flags.has('--overrides') && mode !== 'counterfactual')
      throw new Error('Overrides require counterfactual mode');
    if (
      flags.has('--overrides') &&
      (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    )
      throw new Error('Overrides must be an object keyed by step');
    const result = await execute(
      { module: b, mode, tape: await readTape(a), profile, ...(overrides ? { overrides } : {}) },
      timeoutMs,
    );
    if (!result.ok || !result.run) throw new Error(result.error ?? 'Worker returned no run');
    output({
      mode,
      profile,
      failure: result.run.tape.result.failure,
      remaining: result.run.remaining,
      violation: result.run.violation,
    });
    process.exitCode = result.run.violation
      ? 2
      : result.run.remaining || result.run.tape.result.failure
        ? 1
        : 0;
  } else if (command === 'verify') {
    let tape;
    let baseline: Run;
    try {
      tape = await readTape(a);
      const result = await execute({ module: b, mode: 'full', tape, profile }, timeoutMs);
      if (!result.ok || !result.run) throw new Error(result.error ?? 'Worker returned no baseline');
      baseline = result.run;
    } catch (error) {
      verdict({ verdict: 'cannot_reproduce', message: String(error) });
      return;
    }
    const baselineVerdict = judgeBaseline(tape, baseline);
    if (baselineVerdict) {
      verdict(baselineVerdict);
      return;
    }
    try {
      const result = await execute({ module: c, mode: 'full', tape, profile }, timeoutMs);
      if (!result.ok || !result.run)
        throw new Error(result.error ?? 'Worker returned no candidate');
      verdict(judgeCandidate(tape, result.run));
    } catch (error) {
      verdict({
        verdict: 'cannot_judge',
        message: `Candidate could not complete: ${String(error)}`,
      });
    }
  } else if (command === 'diff') {
    const difference = traceDiff(await readTape(a), await readTape(b));
    output({ firstDivergence: difference });
    process.exitCode = difference ? 1 : 0;
  } else {
    output({
      status: 'not_implemented',
      spec: 'https://github.com/waqas-rashid1/agent-tape/blob/main/docs/export-eval.md',
      message: 'Bridge specification only; no eval export is produced in v1.',
    });
    process.exitCode = 2;
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
