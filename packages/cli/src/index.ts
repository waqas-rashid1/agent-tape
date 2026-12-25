#!/usr/bin/env node
import { readFile, lstat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { loadConfig } from './config.js';
import {
  judgeBaseline,
  prepareTape,
  recoverJournal,
  type FileRun,
  judgeCandidate,
  readTape,
  traceDiff,
  writeTape,
  type VerdictResult,
  type Run,
  verifyTapeFile,
  traceDiffFiles,
  scrubTape,
  archiveTape,
  restoreArchive,
} from '@agent-tape/core';
import { execute } from './runner.js';
import { terminalDiff, htmlDiff, githubMarkdown, shellQuote } from './presentation.js';
import { initProject, doctor } from './onboarding.js';

const usage = `agenttape — deterministic fix verification
  record <agent.mjs> <output.tape.jsonl> [--timeout-ms 60000]
  replay <tape> <agent.mjs> [--mode full|partial|counterfactual] [--profile strict|structural] [--overrides patches.json] [--timeout-ms 60000]
  verify <tape> <baseline.mjs> <candidate.mjs> [--profile strict|structural] [--timeout-ms 60000]
  verify <tape>                       Validate integrity only (does not certify a fix)
  diff <left.tape.jsonl> <right.tape.jsonl> [--json|--quiet|--html out.html|--format github-md]
  scrub <tape> <scrubbed.tape.jsonl>
  archive <tape> <out.zst> | restore <in.zst> <out.tape.jsonl>
  init [directory] | doctor [directory]
  recover <recording.journal> <inspection.tape.jsonl>
  record/replay/verify support --disk for bounded-memory sessions.
  verify with no paths loads agenttape.config.json; --config FILE selects another config.
  --match strict|structural is an alias for --profile. verify supports --mode full|partial.
  --debug shows stack traces. record supports --chain, --deduplicate and --agent-name NAME.
  export-eval
  --version
Agent modules export async function run(session). Each run uses a separate process.
Exit codes: 0 success/fixed, 1 failure/difference, 2 cannot judge/reproduce or usage error.`;
let format: string | undefined;
let quiet = false;
let reproduce = '';
let frozenModels: number | undefined;
const output = (value: unknown) =>
  process.stdout.write(
    format === 'github-md'
      ? githubMarkdown(value, reproduce, frozenModels)
      : JSON.stringify(value, null, 2) + '\n',
  );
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
    if (['--json', '--quiet', '--debug', '--chain', '--deduplicate', '--disk'].includes(arg)) {
      if (flags.has(arg)) throw new Error('Duplicate option: ' + arg);
      flags.set(arg, 'true');
      continue;
    }
    if (
      ![
        '--config',
        '--mode',
        '--profile',
        '--match',
        '--overrides',
        '--timeout-ms',
        '--agent-name',
        '--html',
        '--format',
      ].includes(arg) ||
      flags.has(arg) ||
      !args[i + 1] ||
      args[i + 1]!.startsWith('--')
    )
      throw new Error('Invalid option: ' + arg);
    flags.set(arg, args[++i]!);
  }
  if (flags.has('--config') || (command === 'verify' && positional.length === 0)) {
    if (!['record', 'verify', 'replay'].includes(command) || positional.length)
      throw new Error('Config requires record/replay/verify without positional paths');
    const config = await loadConfig(flags.get('--config'));
    positional.push(
      ...(command === 'record'
        ? [config.baseline, config.tape]
        : command === 'replay'
          ? [config.tape, config.baseline]
          : [config.tape, config.baseline, config.candidate]),
    );
    if (command !== 'record' && !flags.has('--match') && !flags.has('--profile'))
      flags.set('--match', config.match);
  }
  const counts: Record<string, number> = {
    record: 2,
    replay: 2,
    verify: 3,
    diff: 2,
    'export-eval': 0,
    scrub: 2,
    archive: 2,
    restore: 2,
    recover: 2,
    init: positional.length ? 1 : 0,
    doctor: positional.length ? 1 : 0,
  };
  if (command === 'verify' && positional.length === 1) counts.verify = 1;
  if (!Object.hasOwn(counts, command) || positional.length !== counts[command])
    throw new Error(usage);
  const allowed =
    command === 'replay'
      ? ['--mode', '--profile', '--match', '--overrides', '--timeout-ms']
      : command === 'verify'
        ? ['--profile', '--match', '--mode', '--timeout-ms', '--format']
        : command === 'record'
          ? ['--timeout-ms', '--chain', '--deduplicate', '--agent-name']
          : command === 'diff'
            ? ['--json', '--quiet', '--html', '--format']
            : [];
  allowed.push('--debug');
  if (['record', 'verify', 'replay'].includes(command)) allowed.push('--config', '--disk');
  for (const key of flags.keys())
    if (!allowed.includes(key)) throw new Error(`${key} is not supported for ${command}`);
  if (flags.has('--profile') && flags.has('--match'))
    throw new Error('Use either --profile or --match');
  const profile = flags.get('--match') ?? flags.get('--profile') ?? 'strict';
  format = flags.get('--format');
  quiet = flags.has('--quiet');
  if (format !== undefined && format !== 'github-md')
    throw new Error('Only --format github-md is supported');
  if ([flags.has('--json'), quiet, !!format].filter(Boolean).length > 1)
    throw new Error('Choose one output format');
  reproduce =
    'npx agenttape ' +
    [command, ...process.argv.slice(3).filter((x) => x !== '--debug')].map(shellQuote).join(' ');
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
  if (command === 'init') {
    output(await initProject(a ?? '.'));
    return;
  }
  if (command === 'doctor') {
    const report = await doctor(a ?? '.');
    output(report);
    process.exitCode = report.nodeSupported ? 0 : 2;
    return;
  }
  if (command === 'verify' && positional.length === 1) {
    if (flags.size && [...flags.keys()].some((k) => k !== '--debug'))
      throw new Error('Integrity verification does not accept replay options');
    output(await verifyTapeFile(a));
    return;
  }
  if (command === 'recover') {
    output(await recoverJournal(a, b));
    return;
  }
  if (command === 'scrub') {
    await writeTape(b, scrubTape(await readTape(a)), { chain: true });
    output({
      path: b,
      scrubbed: true,
      message: 'Sharing copy only; redacted evidence cannot certify fixes. Inspect before sharing.',
    });
    return;
  }
  if (command === 'archive' || command === 'restore') {
    await (command === 'archive' ? archiveTape(a, b) : restoreArchive(a, b));
    output({ path: b });
    return;
  }
  if (command === 'record') {
    if (!b.endsWith('.tape.jsonl')) throw new Error('Tape path must end in .tape.jsonl');
    try {
      await lstat(b);
      throw new Error('Refusing existing tape path: ' + b);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const result = await execute(
      {
        module: a,
        ...(flags.has('--disk')
          ? {
              outputPath: resolve(b),
              ioOptions: { chain: flags.has('--chain'), deduplicate: flags.has('--deduplicate') },
            }
          : {}),
        mode: 'live',
        profile,
        ...(flags.has('--agent-name') ? { agentName: flags.get('--agent-name')! } : {}),
      },
      timeoutMs,
    );
    if (flags.has('--disk')) {
      if (!result.ok || !result.run)
        throw new Error(result.error ?? 'Worker returned no recording');
      output({
        path: b,
        calls: (result.run as FileRun).recordedCalls,
        failure: result.run.tape.result.failure,
      });
      process.exitCode = result.run.tape.result.failure ? 1 : 0;
      return;
    }
    if (!result.ok || !result.tape) throw new Error(result.error ?? 'Worker returned no tape');
    await writeTape(b, result.tape, {
      chain: flags.has('--chain'),
      deduplicate: flags.has('--deduplicate'),
    });
    output({ path: b, calls: result.tape.calls.length, failure: result.tape.result.failure });
    process.exitCode = result.tape.result.failure ? 1 : 0;
  } else if (command === 'replay') {
    const mode = flags.get('--mode') ?? 'full';
    if (mode !== 'full' && mode !== 'partial' && mode !== 'counterfactual')
      throw new Error(
        'Replay mode must be full, partial or counterfactual; use record for live capture',
      );
    if (flags.has('--disk') && (mode === 'counterfactual' || flags.has('--overrides')))
      throw new Error(
        'Disk replay supports full/partial only; counterfactual requires materialized replay',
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
      {
        module: b,
        mode,
        ...(flags.has('--disk') ? { tapePath: resolve(a) } : { tape: await readTape(a) }),
        profile,
        ...(overrides ? { overrides } : {}),
      },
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
    const mode = flags.get('--mode') ?? 'full';
    if (mode !== 'full' && mode !== 'partial')
      throw new Error(
        'Verification mode must be full or partial; counterfactual is exploratory only',
      );
    if (flags.has('--disk')) {
      let evidence;
      try {
        evidence = await prepareTape(a);
      } catch (error) {
        verdict({ verdict: 'cannot_reproduce', message: String(error) });
        return;
      }
      try {
        const tape = { header: evidence.header, calls: [], result: evidence.result };
        let baseline: Run;
        try {
          const r = await execute(
            { module: b, mode: 'full', tapePath: evidence.path, profile },
            timeoutMs,
          );
          if (!r.ok || !r.run) throw new Error(r.error);
          baseline = r.run;
        } catch (error) {
          verdict({ verdict: 'cannot_reproduce', message: String(error) });
          return;
        }
        frozenModels = (baseline as FileRun).modelCalls;
        const initial = judgeBaseline(tape, baseline);
        if (initial) {
          verdict(initial);
          return;
        }
        try {
          const r = await execute({ module: c, mode, tapePath: evidence.path, profile }, timeoutMs);
          if (!r.ok || !r.run) throw new Error(r.error);
          if (mode === 'full') frozenModels += (r.run as FileRun).modelCalls;
          verdict(judgeCandidate(tape, r.run));
        } catch (error) {
          verdict({ verdict: 'cannot_judge', message: String(error) });
        }
      } finally {
        await evidence.dispose();
      }
      return;
    }
    let tape;
    let baseline: Run;
    try {
      tape = await readTape(a);
      const result = await execute({ module: b, mode: 'full', tape, profile }, timeoutMs);
      if (!result.ok || !result.run) throw new Error(result.error ?? 'Worker returned no baseline');
      baseline = result.run;
      frozenModels = baseline.tape.calls.filter((call) => call.kind === 'llm').length;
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
      const result = await execute({ module: c, mode, tape, profile }, timeoutMs);
      if (!result.ok || !result.run)
        throw new Error(result.error ?? 'Worker returned no candidate');
      if (mode === 'full')
        frozenModels =
          (frozenModels ?? 0) + result.run.tape.calls.filter((call) => call.kind === 'llm').length;
      verdict(judgeCandidate(tape, result.run));
    } catch (error) {
      verdict({
        verdict: 'cannot_judge',
        message: `Candidate could not complete: ${String(error)}`,
      });
    }
  } else if (command === 'diff') {
    const difference = await traceDiffFiles(a, b);
    let left;
    if (flags.has('--html')) {
      left = await readTape(a);
      const right = await readTape(b);
      await writeFile(flags.get('--html')!, htmlDiff(left, right, difference), {
        flag: 'wx',
        mode: 0o600,
      });
    }
    left ??= {
      header: { type: 'header' as const, version: 1 as const, snapshotId: null },
      calls: [],
      result: { type: 'result' as const, failure: null },
    };
    if (quiet || (process.stdout.isTTY && !flags.has('--json') && !format))
      console.log(
        terminalDiff(difference, left, !!process.stdout.isTTY && !process.env.NO_COLOR, quiet),
      );
    else output({ firstDivergence: difference });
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
  console.error(
    process.argv.includes('--debug') && error instanceof Error
      ? error.stack
      : error instanceof Error
        ? error.message
        : String(error),
  );
  console.error('Next: npx agenttape --help (check paths/options); use --debug for a stack trace.');
  process.exitCode = 2;
});
