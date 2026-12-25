import { mkdtemp, open, rm, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  Session,
  TapeBoundaryError,
  canonical,
  failureSignature,
  judgeBaseline,
  judgeCandidate,
  validateHeader,
  type Json,
  type Kind,
  type CallContext,
  type Header,
  type Result,
  type Run,
  type Call,
  type Tape,
  type Mode,
  type Profile,
  type VerdictResult,
} from './index.js';
import { iterateTape, writeTapeRecords, type TapeIOOptions } from './io.js';

export type BoundarySession = Pick<
  Session,
  | 'mode'
  | 'profile'
  | 'wrap'
  | 'wrapLlm'
  | 'wrapTool'
  | 'wrapMcp'
  | 'wrapShell'
  | 'wrapFs'
  | 'wrapGit'
>;
export type FileOrchestration = (session: BoundarySession) => unknown | Promise<unknown>;
export interface FileRun extends Run {
  modelCalls: number;
  recordedCalls: number;
}

/** Validate and expand ALL evidence before running user code. Snapshot lives in a private directory. */
export async function prepareTape(path: string, options: TapeIOOptions = {}) {
  const directory = await mkdtemp(
    join(options.temporaryDirectory ?? tmpdir(), 'agenttape-evidence-'),
  );
  const snapshot = join(directory, 'snapshot.tape.jsonl');
  let header!: Header,
    result!: Result,
    count = 0;
  async function* source() {
    for await (const record of iterateTape(path, options)) {
      if (record.type === 'header') {
        header = { ...record };
        delete header.storage;
      } else if (record.type === 'call') count++;
      else result = record;
      yield record;
    }
  }
  try {
    await writeTapeRecords(snapshot, source(), { ...options, deduplicate: false });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    path: snapshot,
    header,
    result,
    count,
    dispose: () => rm(directory, { recursive: true, force: true }),
  };
}

/** Sequential, bounded-memory session; reuses the exact in-memory boundary matcher/error codec. */
export class FileSession implements BoundarySession {
  readonly mode: Mode;
  readonly profile: Profile;
  private started = false;
  private closed = false;
  private pending: string | null = null;
  private violation: TapeBoundaryError | null = null;
  private consumed = 0;
  private completed = 0;
  private modelCalls = 0;
  private constructor(
    private header: Header,
    private result: Result,
    private count: number,
    mode: 'full' | 'partial' | 'live',
    profile: Profile,
    private next?: () => Promise<Call | undefined>,
    private append?: (call: Call) => Promise<void>,
  ) {
    this.mode = mode;
    this.profile = profile;
  }
  static async replay(
    path: string,
    options: TapeIOOptions & { mode?: 'full' | 'partial'; profile?: Profile } = {},
  ) {
    if (options.mode !== undefined && !['full', 'partial'].includes(options.mode))
      throw new Error('File replay requires full or partial mode');
    if (options.profile !== undefined && !['strict', 'structural'].includes(options.profile))
      throw new Error('Invalid match profile');
    const evidence = await prepareTape(path, options);
    const records = iterateTape(evidence.path, options);
    try {
      await records.next();
    } catch (error) {
      await evidence.dispose();
      throw error;
    }
    const session = new FileSession(
      evidence.header,
      evidence.result,
      evidence.count,
      options.mode ?? 'full',
      options.profile ?? 'strict',
      async () => {
        const item = await records.next();
        return item.value?.type === 'call' ? item.value : undefined;
      },
    );
    return {
      session,
      dispose: async () => {
        try {
          await records.return(undefined);
        } finally {
          await evidence.dispose();
        }
      },
    };
  }
  static recording(header: Header, append: (call: Call) => Promise<void>) {
    validateHeader(header);
    return new FileSession(
      header,
      { type: 'result', failure: null },
      0,
      'live',
      'strict',
      undefined,
      append,
    );
  }
  private reject(name: string, message: string): never {
    this.violation ??= new TapeBoundaryError(name, message);
    throw this.violation;
  }
  wrap<I extends Json, O extends Json>(
    kind: Kind,
    name: string,
    implementation: (input: I) => O | Promise<O>,
    context: CallContext = {},
  ) {
    // Validate wrapper definition immediately using the same contract as Session.
    new Session({ mode: 'live' }).wrap(kind, name, implementation, context);
    context = { ...context };
    return async (input: I): Promise<O> => {
      if (!this.started || this.closed)
        return this.reject(name, 'Boundary called outside session.run: ' + name);
      if (this.pending) return this.reject(name, 'Concurrent boundary unsupported: ' + name);
      if (this.consumed >= 100000)
        return this.reject(name, 'Maximum recorded call count exceeded: ' + name);
      let saved: I;
      try {
        saved = JSON.parse(canonical(input)) as I;
      } catch (error) {
        return this.reject(name, `${name}: ${String(error)}`);
      }
      this.pending = name;
      const step = this.consumed++;
      try {
        const expected = await this.next?.();
        const source: Tape = {
          header: this.header,
          calls: expected ? [{ ...expected, seq: 0 }] : [],
          result: this.result,
        };
        const child = new Session(
          this.mode === 'live'
            ? {
                mode: 'live',
                ...(this.header.agentName ? { agentName: this.header.agentName } : {}),
                ...(this.header.structuralVersion
                  ? { structuralVersion: this.header.structuralVersion }
                  : {}),
              }
            : { mode: this.mode, tape: source, profile: this.profile },
        );
        let value!: O,
          error: unknown,
          failed = false;
        const run = await child.run(async () => {
          try {
            value = await child.wrap(kind, name, implementation, context)(saved);
          } catch (caught) {
            failed = true;
            error = caught;
            throw caught;
          }
        });
        if (run.violation) {
          if (run.violation.diagnostic) run.violation.diagnostic.step = step;
          this.violation ??= run.violation;
          throw run.violation;
        }
        const call = run.tape.calls[0]!;
        await this.append?.({ ...call, seq: step });
        this.completed++;
        if (kind === 'llm') this.modelCalls++;
        if (failed) throw error;
        return value;
      } catch (error) {
        // Storage failures cannot be swallowed into successful certification.
        if (this.completed <= step && !this.violation)
          this.violation = new TapeBoundaryError(
            name,
            `Incomplete boundary ${name}: ${String(error)}`,
          );
        throw error;
      } finally {
        this.pending = null;
      }
    };
  }
  wrapLlm<I extends Json, O extends Json>(n: string, f: (i: I) => O | Promise<O>, c?: CallContext) {
    return this.wrap('llm', n, f, c);
  }
  wrapTool<I extends Json, O extends Json>(
    n: string,
    f: (i: I) => O | Promise<O>,
    c?: CallContext,
  ) {
    return this.wrap('tool', n, f, c);
  }
  wrapMcp<I extends Json, O extends Json>(n: string, f: (i: I) => O | Promise<O>, c?: CallContext) {
    return this.wrap('mcp', n, f, c);
  }
  wrapShell<I extends Json, O extends Json>(
    n: string,
    f: (i: I) => O | Promise<O>,
    c?: CallContext,
  ) {
    return this.wrap('shell', n, f, c);
  }
  wrapFs<I extends Json, O extends Json>(n: string, f: (i: I) => O | Promise<O>, c?: CallContext) {
    return this.wrap('fs', n, f, c);
  }
  wrapGit<I extends Json, O extends Json>(n: string, f: (i: I) => O | Promise<O>, c?: CallContext) {
    return this.wrap('git', n, f, c);
  }
  async run(orchestration: FileOrchestration): Promise<FileRun> {
    if (this.started) throw new Error('Sessions are single use');
    this.started = true;
    // Session owns stable failure tagging; no duplicated error fingerprint algorithm.
    const outer = await new Session({ mode: 'live' }).run(() => orchestration(this));
    this.closed = true;
    if (this.pending)
      this.violation ??= new TapeBoundaryError(
        this.pending,
        'Orchestration returned with unawaited call: ' + this.pending,
      );
    return {
      mode: this.mode,
      tape: { header: this.header, calls: [], result: outer.tape.result },
      violation: this.violation,
      consumed: this.consumed,
      remaining: Math.max(0, this.count - this.consumed),
      modelCalls: this.modelCalls,
      recordedCalls: this.completed,
    };
  }
}

export async function verifyFile(
  path: string,
  baseline: FileOrchestration,
  candidate: FileOrchestration,
  options: TapeIOOptions & { profile?: Profile; mode?: 'full' | 'partial' } = {},
): Promise<VerdictResult> {
  if (options.mode !== undefined && !['full', 'partial'].includes(options.mode))
    return { verdict: 'cannot_judge', message: 'Fix verification requires full or partial mode' };
  let evidence: Awaited<ReturnType<typeof prepareTape>>;
  try {
    evidence = await prepareTape(path, options);
  } catch (error) {
    return { verdict: 'cannot_reproduce', message: String(error) };
  }
  const summary: Tape = { header: evidence.header, calls: [], result: evidence.result };
  let baselinePassed = false;
  try {
    const original = await FileSession.replay(evidence.path, { ...options, mode: 'full' });
    let verdict: VerdictResult | null;
    try {
      verdict = judgeBaseline(summary, await original.session.run(baseline));
    } finally {
      await original.dispose();
    }
    if (verdict) return verdict;
    baselinePassed = true;
    const next = await FileSession.replay(evidence.path, options);
    try {
      return judgeCandidate(summary, await next.session.run(candidate));
    } finally {
      await next.dispose();
    }
  } catch (error) {
    return {
      verdict: baselinePassed ? 'cannot_judge' : 'cannot_reproduce',
      message: String(error),
    };
  } finally {
    await evidence.dispose();
  }
}

/** Write each completed boundary durably before returning it. Journal is evidence, never executable recovery. */
export async function recordFile(
  path: string,
  orchestration: FileOrchestration,
  options: TapeIOOptions & { agentName?: string; structuralVersion?: 2 } = {},
): Promise<FileRun> {
  for (const value of [options.maxBytes, options.maxLineBytes, options.blobThreshold])
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 1))
      throw new Error('Tape limits must be positive safe integers');
  if (!path.endsWith('.tape.jsonl')) throw new Error('Tape path must end in .tape.jsonl');
  try {
    await lstat(path);
    throw new Error('Refusing existing tape path: ' + path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const journal = resolve(path) + '.journal';
  const handle = await open(journal, 'wx', 0o600);
  const header: Header = {
    type: 'header',
    version: 1,
    snapshotId: null,
    ...(options.agentName ? { agentName: options.agentName } : {}),
    ...(options.structuralVersion ? { structuralVersion: options.structuralVersion } : {}),
  };
  let bytes = 0;
  async function append(record: Header | Call | Result) {
    const text = canonical(record) + '\n';
    bytes += Buffer.byteLength(text);
    if (
      bytes > (options.maxBytes ?? 512 * 1024 * 1024) ||
      Buffer.byteLength(text) > (options.maxLineBytes ?? 64 * 1024 * 1024)
    )
      throw new Error('Recording exceeds byte limits');
    await handle.writeFile(text);
    await handle.sync();
  }
  try {
    validateHeader(header);
    await append(header);
    const session = FileSession.recording(header, append);
    const run = await session.run(orchestration);
    if (run.violation) throw run.violation;
    await append(run.tape.result);
    await handle.close();
    await writeTapeRecords(path, journalRecords(journal, options), options);
    await rm(journal);
    return run;
  } finally {
    await handle.close();
  }
}

async function* journalRecords(path: string, options: TapeIOOptions = {}, recover = false) {
  // Reuse the bounded UTF-8 line reader; ignore only an incomplete final line on explicit recovery.
  const { journalLines } = await import('./io.js');
  let header = false,
    ended = false;
  for await (const line of journalLines(path, options, recover)) {
    const record = JSON.parse(line);
    if (!header) {
      header = true;
      if (recover) record.incomplete = true;
    }
    if (record.type === 'result') ended = true;
    yield record as Header | Call | Result;
  }
  if (recover && !ended)
    yield {
      type: 'result' as const,
      failure: failureSignature('IncompleteRecording', 'recording'),
    };
}
export async function recoverJournal(journal: string, output: string, options: TapeIOOptions = {}) {
  await writeTapeRecords(output, journalRecords(journal, options, true), options);
  return {
    path: output,
    incomplete: true,
    message:
      'Recovered inspection copy only; incomplete evidence cannot certify fixes. External effects are never resumed.',
  };
}
