import { createHash, randomUUID } from 'node:crypto';
import { open, link, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { TextDecoder } from 'node:util';
import { constants } from 'node:fs';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Kind = 'llm' | 'tool' | 'mcp' | 'shell' | 'fs' | 'git';
export type Mode = 'full' | 'partial' | 'live' | 'counterfactual';
export type Profile = 'strict' | 'structural';
export type Verdict = 'still_failing' | 'fixed' | 'diverged' | 'cannot_judge' | 'cannot_reproduce';
export interface Failure {
  errorClass: string;
  span: string;
  routeSuffix: string;
  assertionId: string | null;
  signature: string;
}
export interface RecordedError {
  name: string;
  message: string;
  failure: Failure;
  builtinType?: string;
  properties?: Record<string, Json>;
}
export type Outcome = { ok: true; value: Json } | { ok: false; error: RecordedError };
export interface Header {
  type: 'header';
  version: 1;
  snapshotId: string | null;
}
export interface Call {
  type: 'call';
  seq: number;
  kind: Kind;
  name: string;
  input: Json;
  inputHash: string;
  structuralHash: string;
  outcome: Outcome;
}
export interface Result {
  type: 'result';
  failure: Failure | null;
}
export interface Tape {
  header: Header;
  calls: Call[];
  result: Result;
}
export interface VerdictResult {
  verdict: Verdict;
  message: string;
  callName?: string;
}
export interface CallContext {
  routeSuffix?: string;
  assertionId?: string;
}
export const MAX_TAPE_BYTES = 64 * 1024 * 1024;
export const MAX_CALLS = 100_000;
export const MAX_JSON_DEPTH = 100;
const kinds: Kind[] = ['llm', 'tool', 'mcp', 'shell', 'fs', 'git'];

/** JSON-only boundary contract: reject lossy encodings instead of silently altering I/O. */
export function canonical(value: unknown): string {
  const seen = new Set<object>();
  function visit(v: unknown, depth = 0): string {
    if (depth > MAX_JSON_DEPTH) throw new TypeError('JSON nesting exceeds supported depth');
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0)) return JSON.stringify(v);
    if (typeof v !== 'object' || v === null)
      throw new TypeError(
        'Boundary values must be lossless JSON; encode binary, undefined and special numbers explicitly',
      );
    if (Object.getOwnPropertySymbols(v).length)
      throw new TypeError('Symbol properties are unsupported');
    for (const key of Object.getOwnPropertyNames(v)) {
      const descriptor = Object.getOwnPropertyDescriptor(v, key)!;
      if (
        descriptor.get ||
        descriptor.set ||
        (!descriptor.enumerable && !(Array.isArray(v) && key === 'length'))
      )
        throw new TypeError('Accessors and hidden properties are unsupported');
    }
    if (seen.has(v)) throw new TypeError('Cyclic boundary value');
    seen.add(v);
    let encoded: string;
    if (Array.isArray(v)) {
      if (Object.keys(v).length !== v.length || Object.keys(v).some((key, i) => key !== String(i)))
        throw new TypeError('Sparse or decorated arrays are unsupported');
      encoded = '[' + Array.from(v, (item) => visit(item, depth + 1)).join(',') + ']';
    } else {
      if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
        throw new TypeError('Boundary values must be plain JSON objects');
      if (Object.getOwnPropertySymbols(v).length)
        throw new TypeError('Symbol properties are unsupported');
      encoded =
        '{' +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + visit((v as Record<string, unknown>)[k], depth + 1))
          .join(',') +
        '}';
    }
    seen.delete(v);
    return encoded;
  }
  return visit(value);
}
const hash = (value: unknown): string =>
  createHash('sha256').update(canonical(value)).digest('hex');
const clone = <T>(value: T): T => JSON.parse(canonical(value)) as T;

/** Explicit structural normalization v1. It never changes persisted inputs or frozen outputs. */
function normalize(value: Json, kind: Kind): Json {
  if (Array.isArray(value))
    return value
      .filter(
        (v) =>
          !(
            kind === 'llm' &&
            v &&
            typeof v === 'object' &&
            !Array.isArray(v) &&
            v.role === 'system'
          ),
      )
      .map((v) => normalize(v, kind));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            !['timestamp', 'createdAt', 'updatedAt'].includes(key) &&
            !(kind === 'llm' && ['system', 'systemPrompt'].includes(key)),
        )
        .map(([key, v]) => [key, normalize(v, kind)]),
    );
  return value;
}
function hashes(kind: Kind, name: string, input: Json) {
  return {
    inputHash: hash(input),
    structuralHash: hash({ kind, name, input: normalize(input, kind) }),
  };
}
export function failureSignature(
  errorClass: string,
  span: string,
  routeSuffix = '',
  assertionId: string | null = null,
): Failure {
  return {
    errorClass,
    span,
    routeSuffix,
    assertionId,
    signature: hash({ errorClass, span, routeSuffix, assertionId }),
  };
}
function errorClass(error: Error): string {
  if (typeof error.name === 'string' && error.name && error.name !== 'Error') return error.name;
  return error.constructor?.name || 'Error';
}
const builtinErrors: Record<string, ErrorConstructor> = {
  Error,
  TypeError,
  RangeError,
  ReferenceError,
  SyntaxError,
  URIError,
  EvalError,
};
const reservedErrorProperties = new Set([
  'name',
  'message',
  'stack',
  'cause',
  'constructor',
  'prototype',
  '__proto__',
]);
function serializeError(error: unknown, failure: Failure): RecordedError {
  const result: RecordedError = {
    name:
      error instanceof Error && typeof error.name === 'string' ? error.name : failure.errorClass,
    message: error instanceof Error ? error.message : String(error),
    failure,
  };
  if (!(error instanceof Error)) return result;
  for (const [name, constructor] of Object.entries(builtinErrors))
    if (error.constructor === constructor) result.builtinType = name;
  const entries: [string, Json][] = [];
  for (const key of Object.keys(error)) {
    if (['name', 'message', 'stack', 'cause'].includes(key)) continue;
    if (reservedErrorProperties.has(key)) throw new Error('Unsupported error property: ' + key);
    const descriptor = Object.getOwnPropertyDescriptor(error, key)!;
    if (descriptor.get || descriptor.set) throw new Error('Error accessors are unsupported');
    entries.push([key, clone(descriptor.value) as Json]);
  }
  if (entries.length) result.properties = Object.fromEntries(entries);
  return result;
}
function restoreError(recorded: RecordedError): Error {
  // Legacy v1 records omit builtinType and retain their original generic Error behavior.
  const Constructor =
    recorded.builtinType && Object.hasOwn(builtinErrors, recorded.builtinType)
      ? builtinErrors[recorded.builtinType]!
      : Error;
  const error = new Constructor(recorded.message);
  error.name = recorded.name;
  for (const [key, value] of Object.entries(recorded.properties ?? {}))
    Object.defineProperty(error, key, {
      value: clone(value),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  return error;
}
const tagged = new WeakMap<object, Failure>();
function failureOf(error: unknown, span = 'orchestration', context: CallContext = {}): Failure {
  if (typeof error === 'object' && error !== null && tagged.has(error)) return tagged.get(error)!;
  return failureSignature(
    error instanceof Error ? errorClass(error) : 'ThrownValue',
    span,
    context.routeSuffix ?? '',
    context.assertionId ?? null,
  );
}
/** Attach stable application route/assertion identity before throwing an error. */
export function tagFailure<T extends Error>(error: T, span: string, context: CallContext = {}): T {
  tagged.set(
    error,
    failureSignature(
      errorClass(error),
      span,
      context.routeSuffix ?? '',
      context.assertionId ?? null,
    ),
  );
  return error;
}
export class TapeBoundaryError extends Error {
  constructor(
    public readonly callName: string,
    message: string,
  ) {
    super(message);
    this.name = 'TapeBoundaryError';
  }
}
export interface SessionOptions {
  mode: Mode;
  tape?: Tape;
  profile?: Profile;
  overrides?: Record<number, Outcome>;
  snapshotId?: string;
}
export class Session {
  readonly mode: Mode;
  readonly profile: Profile;
  private readonly source: Tape | undefined;
  private readonly overrides: Record<number, Outcome>;
  private readonly snapshotId: string | null;
  private calls: Call[] = [];
  private cursor = 0;
  private violation: TapeBoundaryError | null = null;
  private pending = 0;
  private activeCallName: string | null = null;
  private started = false;
  private closed = false;
  constructor(options: SessionOptions) {
    if (!['full', 'partial', 'live', 'counterfactual'].includes(options.mode))
      throw new Error('Invalid replay mode');
    if (options.profile !== undefined && !['strict', 'structural'].includes(options.profile))
      throw new Error('Invalid match profile');
    if (options.mode !== 'live' && !options.tape) throw new Error('Replay requires a tape');
    if (options.mode === 'live' && options.tape) throw new Error('live is capture only');
    if (options.snapshotId !== undefined && typeof options.snapshotId !== 'string')
      throw new Error('snapshotId must be a string');
    if (
      options.overrides !== undefined &&
      (!options.overrides ||
        Array.isArray(options.overrides) ||
        typeof options.overrides !== 'object')
    )
      throw new Error('Overrides must be an object keyed by step');
    if (options.overrides !== undefined && options.mode !== 'counterfactual')
      throw new Error('Overrides require counterfactual mode');
    if (options.tape) validateTape(options.tape);
    this.mode = options.mode;
    this.profile = options.profile ?? 'strict';
    this.source = options.tape ? clone(options.tape) : undefined;
    this.overrides = clone(options.overrides ?? {});
    for (const [key, outcome] of Object.entries(this.overrides)) {
      const seq = Number(key);
      if (!Number.isInteger(seq) || seq < 0 || String(seq) !== key || !this.source?.calls[seq])
        throw new Error('Override step is outside tape bounds: ' + key);
      validateOutcome(outcome);
    }
    this.snapshotId = options.snapshotId ?? this.source?.header.snapshotId ?? null;
  }
  private reject(name: string, message: string): never {
    const error = new TapeBoundaryError(name, message);
    this.violation ??= error;
    throw error;
  }
  wrap<I extends Json, O extends Json>(
    kind: Kind,
    name: string,
    implementation: (input: I) => O | Promise<O>,
    context: CallContext = {},
  ): (input: I) => Promise<O> {
    if (!kinds.includes(kind) || typeof name !== 'string' || !name)
      throw new Error('A boundary requires a valid kind and exact name');
    if (typeof implementation !== 'function')
      throw new Error('Boundary implementation must be a function');
    if (context.routeSuffix !== undefined && typeof context.routeSuffix !== 'string')
      throw new Error('routeSuffix must be a string');
    if (context.assertionId !== undefined && typeof context.assertionId !== 'string')
      throw new Error('assertionId must be a string');
    context = { ...context };
    return async (input: I): Promise<O> => {
      if (!this.started || this.closed)
        return this.reject(name, 'Boundary called outside session.run: ' + name);
      // Concurrent boundaries make invocation/completion interleavings ambiguous in v1.
      if (this.pending) return this.reject(name, 'Concurrent boundary unsupported: ' + name);
      let saved: I;
      try {
        saved = clone(input);
      } catch (error) {
        return this.reject(name, `${name}: ${String(error)}`);
      }
      if (this.cursor >= MAX_CALLS)
        return this.reject(name, 'Maximum recorded call count exceeded: ' + name);
      const seq = this.cursor++;
      const digest = hashes(kind, name, saved);
      const expected = this.source?.calls[seq];
      if (this.mode !== 'live') {
        if (!expected) return this.reject(name, 'Unrecorded call: ' + name);
        if (expected.kind !== kind || expected.name !== name)
          return this.reject(
            name,
            `Unrecorded call: ${name}; expected ${expected.name} at step ${seq}`,
          );
        const matchKey = this.profile === 'strict' ? 'inputHash' : 'structuralHash';
        if (digest[matchKey] !== expected[matchKey])
          return this.reject(
            name,
            `Unrecorded input for call: ${name} at step ${seq} (${this.profile})`,
          );
      }
      this.pending++;
      this.activeCallName = name;
      try {
        // Reserve this boundary through a microtask even when its outcome is frozen.
        await Promise.resolve();
        let outcome: Outcome;
        let caughtLiveError = false;
        let originalError: unknown;
        if (this.mode === 'live' || (this.mode === 'partial' && kind === 'llm')) {
          let value: O;
          try {
            value = await implementation(clone(saved));
            outcome = { ok: true, value: null };
          } catch (error) {
            const failure = failureOf(error, name, context);
            caughtLiveError = true;
            originalError = error;
            try {
              outcome = { ok: false, error: serializeError(error, failure) };
            } catch (encodingError) {
              return this.reject(
                name,
                `Unsupported error metadata for ${name}: ${String(encodingError)}`,
              );
            }
          }
          if (outcome.ok) {
            try {
              outcome = { ok: true, value: clone(value!) };
            } catch (error) {
              return this.reject(name, `Unsupported output for ${name}: ${String(error)}`);
            }
          }
        } else outcome = clone(this.overrides[seq] ?? expected!.outcome);
        this.calls.push({
          type: 'call',
          seq,
          kind,
          name,
          input: saved,
          ...digest,
          outcome: clone(outcome),
        });
        if (!outcome.ok) {
          if (caughtLiveError) {
            if (originalError && typeof originalError === 'object')
              tagged.set(originalError, outcome.error.failure);
            throw originalError;
          }
          const error = restoreError(outcome.error);
          tagged.set(error, outcome.error.failure);
          throw error;
        }
        return clone(outcome.value) as O;
      } finally {
        this.pending--;
        this.activeCallName = null;
      }
    };
  }
  wrapLlm<I extends Json, O extends Json>(
    name: string,
    fn: (input: I) => O | Promise<O>,
    context?: CallContext,
  ) {
    return this.wrap('llm', name, fn, context);
  }
  wrapTool<I extends Json, O extends Json>(
    name: string,
    fn: (input: I) => O | Promise<O>,
    context?: CallContext,
  ) {
    return this.wrap('tool', name, fn, context);
  }
  wrapMcp<I extends Json, O extends Json>(
    name: string,
    fn: (input: I) => O | Promise<O>,
    context?: CallContext,
  ) {
    return this.wrap('mcp', name, fn, context);
  }
  wrapShell<I extends Json, O extends Json>(
    name: string,
    fn: (input: I) => O | Promise<O>,
    context?: CallContext,
  ) {
    return this.wrap('shell', name, fn, context);
  }
  wrapFs<I extends Json, O extends Json>(
    name: string,
    fn: (input: I) => O | Promise<O>,
    context?: CallContext,
  ) {
    return this.wrap('fs', name, fn, context);
  }
  wrapGit<I extends Json, O extends Json>(
    name: string,
    fn: (input: I) => O | Promise<O>,
    context?: CallContext,
  ) {
    return this.wrap('git', name, fn, context);
  }
  async run(orchestration: (session: Session) => unknown | Promise<unknown>): Promise<Run> {
    if (this.started) throw new Error('Sessions are single use');
    this.started = true;
    let failure: Failure | null = null;
    try {
      await orchestration(this);
    } catch (error) {
      failure = failureOf(error);
    }
    this.closed = true;
    if (this.pending)
      this.violation ??= new TapeBoundaryError(
        this.activeCallName!,
        'Orchestration returned with unawaited call: ' + this.activeCallName,
      );
    const tape: Tape = {
      header: { type: 'header', version: 1, snapshotId: this.snapshotId },
      calls: clone(this.calls),
      result: { type: 'result', failure },
    };
    return {
      tape,
      violation: this.violation,
      consumed: this.cursor,
      remaining: Math.max(0, (this.source?.calls.length ?? this.cursor) - this.cursor),
    };
  }
}
export interface Run {
  tape: Tape;
  violation: TapeBoundaryError | null;
  consumed: number;
  remaining: number;
}
export type Orchestration = (session: Session) => unknown | Promise<unknown>;
export async function record(orchestration: Orchestration, snapshotId?: string): Promise<Tape> {
  const run = await new Session({
    mode: 'live',
    ...(snapshotId === undefined ? {} : { snapshotId }),
  }).run(orchestration);
  if (run.violation) throw run.violation;
  return run.tape;
}
/** Baseline checks are shared by in-process SDK and isolated CLI verification. */
export function judgeBaseline(tape: Tape, run: Run): VerdictResult | null {
  validateTape(tape);
  if (
    run.violation ||
    run.remaining ||
    run.tape.result.failure?.signature !== tape.result.failure?.signature
  ) {
    return {
      verdict: 'cannot_reproduce',
      message: run.violation?.message ?? 'Baseline failure or call sequence did not reproduce',
      ...(run.violation ? { callName: run.violation.callName } : {}),
    };
  }
  if (!tape.result.failure)
    return { verdict: 'cannot_reproduce', message: 'Baseline tape has no failure to verify' };
  return null;
}
export function judgeCandidate(tape: Tape, run: Run): VerdictResult {
  validateTape(tape);
  if (!tape.result.failure)
    return { verdict: 'cannot_reproduce', message: 'Baseline tape has no failure to verify' };
  if (run.violation)
    return {
      verdict: 'cannot_judge',
      callName: run.violation.callName,
      message: run.violation.message,
    };
  if (run.remaining)
    return {
      verdict: 'diverged',
      message: `Candidate stopped before ${run.remaining} recorded call(s)`,
    };
  const failure = run.tape.result.failure;
  if (failure)
    return {
      verdict: failure.signature === tape.result.failure.signature ? 'still_failing' : 'diverged',
      message: `Failure ${failure.signature} at ${failure.span}`,
    };
  return {
    verdict: 'fixed',
    message: 'Original failure gone; all calls matched within tape bounds',
  };
}
/** In-process SDK verification. Use the CLI for separate baseline/candidate processes. */
export async function verify(
  tape: Tape,
  baseline: Orchestration,
  candidate: Orchestration,
  profile: Profile = 'strict',
): Promise<VerdictResult> {
  let source: Tape;
  let original: Run;
  try {
    validateTape(tape);
    source = clone(tape);
    original = await new Session({ mode: 'full', tape: source, profile }).run(baseline);
  } catch (error) {
    return { verdict: 'cannot_reproduce', message: String(error) };
  }
  const baselineVerdict = judgeBaseline(source, original);
  if (baselineVerdict) return baselineVerdict;
  const next = await new Session({ mode: 'full', tape: source, profile }).run(candidate);
  return judgeCandidate(source, next);
}

function exactKeys(value: unknown, expected: string[]): void {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected tape record object');
  const keys = Object.keys(value).sort();
  if (keys.join('\0') !== [...expected].sort().join('\0'))
    throw new Error('Unexpected or missing tape record fields');
}
function validateFailure(f: Failure | null): void {
  if (f === null) return;
  exactKeys(f, ['errorClass', 'span', 'routeSuffix', 'assertionId', 'signature']);
  if (
    !f ||
    typeof f.errorClass !== 'string' ||
    typeof f.span !== 'string' ||
    typeof f.routeSuffix !== 'string' ||
    !(f.assertionId === null || typeof f.assertionId === 'string') ||
    f.signature !== failureSignature(f.errorClass, f.span, f.routeSuffix, f.assertionId).signature
  )
    throw new Error('Invalid failure signature');
}
function validateOutcome(o: Outcome): void {
  if (!o || typeof o.ok !== 'boolean') throw new Error('Invalid outcome');
  exactKeys(o, o.ok ? ['ok', 'value'] : ['ok', 'error']);
  if (o.ok) canonical(o.value);
  else {
    if (
      !o.error ||
      typeof o.error.name !== 'string' ||
      typeof o.error.message !== 'string' ||
      !o.error.failure
    )
      throw new Error('Invalid recorded error');
    exactKeys(o.error, [
      'name',
      'message',
      'failure',
      ...['builtinType', 'properties'].filter((key) => Object.hasOwn(o.error, key)),
    ]);
    if (
      o.error.builtinType !== undefined &&
      (typeof o.error.builtinType !== 'string' ||
        !Object.hasOwn(builtinErrors, o.error.builtinType))
    )
      throw new Error('Invalid built-in error type');
    if (Object.hasOwn(o.error, 'properties')) {
      if (
        !o.error.properties ||
        typeof o.error.properties !== 'object' ||
        Array.isArray(o.error.properties)
      )
        throw new Error('Invalid error properties');
      for (const key of Object.keys(o.error.properties))
        if (reservedErrorProperties.has(key)) throw new Error('Reserved error property');
      canonical(o.error.properties);
    }
    validateFailure(o.error.failure);
  }
}
export function validateTape(tape: Tape): void {
  if (
    !tape ||
    tape.header?.type !== 'header' ||
    tape.header.version !== 1 ||
    !(tape.header.snapshotId === null || typeof tape.header.snapshotId === 'string') ||
    !Array.isArray(tape.calls) ||
    tape.result?.type !== 'result'
  )
    throw new Error('Invalid tape schema');
  exactKeys(tape, ['header', 'calls', 'result']);
  exactKeys(tape.header, ['type', 'version', 'snapshotId']);
  exactKeys(tape.result, ['type', 'failure']);
  if (tape.calls.length > MAX_CALLS) throw new Error('Maximum recorded call count exceeded');
  validateFailure(tape.result.failure);
  tape.calls.forEach((call, seq) => {
    if (
      !call ||
      call.type !== 'call' ||
      call.seq !== seq ||
      !kinds.includes(call.kind) ||
      typeof call.name !== 'string' ||
      !call.name
    )
      throw new Error('Invalid call sequence');
    exactKeys(call, [
      'type',
      'seq',
      'kind',
      'name',
      'input',
      'inputHash',
      'structuralHash',
      'outcome',
    ]);
    const digest = hashes(call.kind, call.name, call.input);
    if (call.inputHash !== digest.inputHash || call.structuralHash !== digest.structuralHash)
      throw new Error('Invalid input hashes');
    validateOutcome(call.outcome);
  });
  canonical(tape);
}
export function sealTape(tape: Tape): string {
  validateTape(tape);
  const body = [tape.header, ...tape.calls, tape.result].map(canonical).join('\n') + '\n';
  const encoded =
    body +
    canonical({
      type: 'seal',
      algorithm: 'sha256',
      digest: createHash('sha256').update(body).digest('hex'),
    }) +
    '\n';
  if (Buffer.byteLength(encoded, 'utf8') > MAX_TAPE_BYTES)
    throw new Error('Tape exceeds 64 MiB size limit');
  return encoded;
}
export function parseTape(text: string): Tape {
  if (Buffer.byteLength(text, 'utf8') > MAX_TAPE_BYTES)
    throw new Error('Tape exceeds 64 MiB size limit');
  if (!text.endsWith('\n')) throw new Error('Truncated tape: missing terminal newline');
  const lines = text.slice(0, -1).split('\n');
  if (lines.length < 3 || lines.some((line) => !line)) throw new Error('Invalid JSONL tape');
  const seal = JSON.parse(lines.pop()!);
  exactKeys(seal, ['type', 'algorithm', 'digest']);
  const body = lines.join('\n') + '\n';
  if (
    seal?.type !== 'seal' ||
    seal.algorithm !== 'sha256' ||
    seal.digest !== createHash('sha256').update(body).digest('hex')
  )
    throw new Error('Tape seal mismatch');
  const values = lines.map((line) => JSON.parse(line));
  const tape: Tape = { header: values[0], calls: values.slice(1, -1), result: values.at(-1) };
  validateTape(tape);
  return tape;
}
/** Atomic no-clobber publication: readers never observe a partially written tape. */
export async function writeTape(path: string, tape: Tape): Promise<void> {
  if (!path.endsWith('.tape.jsonl')) throw new Error('Tape path must end in .tape.jsonl');
  const text = sealTape(tape);
  const temporary = join(dirname(path), `.agenttape-${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
    await handle.close();
    // link is atomic and fails with EEXIST, including for existing symlinks.
    await link(temporary, path);
  } finally {
    await handle.close();
    await unlink(temporary);
  }
}
export async function readTape(path: string): Promise<Tape> {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('Tape must be a regular file');
    if (stat.size > MAX_TAPE_BYTES) throw new Error('Tape exceeds 64 MiB size limit');
    const chunks: Buffer[] = [];
    let length = 0;
    for (;;) {
      const buffer = Buffer.alloc(Math.min(64 * 1024, MAX_TAPE_BYTES + 1 - length));
      const { bytesRead } = await handle.read(buffer);
      if (!bytesRead) break;
      length += bytesRead;
      if (length > MAX_TAPE_BYTES) throw new Error('Tape exceeds 64 MiB size limit');
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return parseTape(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)),
    );
  } finally {
    await handle.close();
  }
}
export interface Divergence {
  callName?: string;
  kind?: Kind;
  step: number;
  field: string;
  left: Json;
  right: Json;
}
/** First difference, including inputs, outputs, errors, lengths and final failure. */
export function traceDiff(left: Tape, right: Tape): Divergence | null {
  validateTape(left);
  validateTape(right);
  if (canonical(left.header) !== canonical(right.header))
    return {
      step: -1,
      field: 'header',
      left: clone(left.header) as unknown as Json,
      right: clone(right.header) as unknown as Json,
    };
  for (let step = 0; step < Math.max(left.calls.length, right.calls.length); step++) {
    const a = left.calls[step],
      b = right.calls[step];
    if (!a || !b)
      return {
        step,
        field: 'call',
        callName: (a ?? b)!.name,
        kind: (a ?? b)!.kind,
        left: (a ?? null) as unknown as Json,
        right: (b ?? null) as unknown as Json,
      };
    for (const field of ['kind', 'name', 'input', 'outcome'] as const)
      if (canonical(a[field]) !== canonical(b[field]))
        return {
          step,
          field,
          callName: a.name,
          kind: a.kind,
          left: a[field] as Json,
          right: b[field] as Json,
        };
  }
  if (canonical(left.result) !== canonical(right.result))
    return {
      step: left.calls.length,
      field: 'result',
      left: left.result as unknown as Json,
      right: right.result as unknown as Json,
    };
  return null;
}
