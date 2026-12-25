import { createHash } from 'node:crypto';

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
  integrity?: 'chain-sha256';
  storage?: 'sidecar-v1';
  structuralVersion?: 2;
  agentName?: string;
  scrubbed?: true;
  incomplete?: true;
  redaction?: { rules: string[]; count: number; policyVersion: string };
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
  diagnostic?: BoundaryDiagnostic;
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
function normalize(value: Json, kind: Kind, version = 1): Json {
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
      .map((v) => normalize(v, kind, version));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            ![
              'timestamp',
              'createdAt',
              'updatedAt',
              ...(version === 2 ? ['requestId', 'request_id'] : []),
            ].includes(key) && !(kind === 'llm' && ['system', 'systemPrompt'].includes(key)),
        )
        .map(([key, v]) => [key, normalize(v, kind, version)]),
    );
  return value;
}
export function hashes(kind: Kind, name: string, input: Json, version = 1) {
  return {
    inputHash: hash(input),
    structuralHash: hash({ kind, name, input: normalize(input, kind, version) }),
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
export interface BoundaryDiagnostic {
  step: number;
  expected: { kind: Kind; name: string; input: Json } | null;
  actual: { kind: Kind; name: string; input: Json };
  field: string;
  partialRecommended: boolean;
  suggestion: string;
}
/** JSON pointer of the first changed field; keys are sorted for stable diagnostics. */
export function firstChangedField(a: Json, b: Json, path = ''): string | null {
  if (Object.is(a, b)) return null;
  if (
    a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    const x = a as Record<string, Json>,
      y = b as Record<string, Json>;
    for (const key of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
      const next = path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
      if (!Object.hasOwn(x, key) || !Object.hasOwn(y, key)) return next;
      const changed = firstChangedField(x[key]!, y[key]!, next);
      if (changed !== null) return changed;
    }
    return null;
  }
  return path || '/';
}
export class TapeBoundaryError extends Error {
  constructor(
    public readonly callName: string,
    message: string,
    public readonly diagnostic?: BoundaryDiagnostic,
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
  agentName?: string;
  structuralVersion?: 2;
}
export class Session {
  readonly mode: Mode;
  readonly profile: Profile;
  private readonly source: Tape | undefined;
  private readonly overrides: Record<number, Outcome>;
  private readonly agentName: string | undefined;
  private readonly structuralVersion: 1 | 2;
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
    if (options.structuralVersion !== undefined && options.structuralVersion !== 2)
      throw new Error('Unsupported structural version');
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
    if (
      options.agentName !== undefined &&
      (typeof options.agentName !== 'string' || !options.agentName)
    )
      throw new Error('agentName must be a nonempty string');
    this.agentName = options.agentName ?? options.tape?.header.agentName;
    this.mode = options.mode;
    this.profile = options.profile ?? 'strict';
    this.source = options.tape ? structuredClone(options.tape) : undefined;
    this.structuralVersion =
      options.tape?.header.structuralVersion ?? options.structuralVersion ?? 1;
    this.overrides = clone(options.overrides ?? {});
    for (const [key, outcome] of Object.entries(this.overrides)) {
      const seq = Number(key);
      if (!Number.isInteger(seq) || seq < 0 || String(seq) !== key || !this.source?.calls[seq])
        throw new Error('Override step is outside tape bounds: ' + key);
      validateOutcome(outcome);
    }
    this.snapshotId = options.snapshotId ?? this.source?.header.snapshotId ?? null;
  }
  private reject(name: string, message: string, diagnostic?: BoundaryDiagnostic): never {
    const error = new TapeBoundaryError(name, message, diagnostic);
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
      const digest = hashes(kind, name, saved, this.structuralVersion);
      const expected = this.source?.calls[seq];
      const diagnostic = (): BoundaryDiagnostic => ({
        step: seq,
        expected: expected
          ? { kind: expected.kind, name: expected.name, input: expected.input }
          : null,
        actual: { kind, name, input: saved },
        field: !expected
          ? '/call'
          : expected.kind !== kind
            ? '/kind'
            : expected.name !== name
              ? '/name'
              : '/input' + (firstChangedField(expected.input, saved) ?? ''),
        partialRecommended:
          kind === 'llm' &&
          expected?.kind === kind &&
          expected.name === name &&
          digest.structuralHash === expected.structuralHash,
        suggestion:
          kind === 'llm' &&
          expected?.kind === kind &&
          expected.name === name &&
          digest.structuralHash === expected.structuralHash
            ? 'For system-prompt experiments use --mode partial --match structural; this explicitly relaxes matching and makes live model calls.'
            : 'Record a new baseline for changed inputs or restore the recorded call and arguments. Partial mode does not bypass matching.',
      });
      if (this.mode !== 'live') {
        if (!expected) return this.reject(name, 'Unrecorded call: ' + name, diagnostic());
        if (expected.kind !== kind || expected.name !== name)
          return this.reject(
            name,
            `Unrecorded call: ${name}; expected ${expected.name} at step ${seq}`,
            diagnostic(),
          );
        const matchKey = this.profile === 'strict' ? 'inputHash' : 'structuralHash';
        if (digest[matchKey] !== expected[matchKey])
          return this.reject(
            name,
            `Unrecorded input for call: ${name} at step ${seq} (${this.profile})`,
            diagnostic(),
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
      header: {
        type: 'header',
        version: 1,
        snapshotId: this.snapshotId,
        ...(this.agentName ? { agentName: this.agentName } : {}),
        ...(this.structuralVersion === 2 ? { structuralVersion: 2 } : {}),
      },
      calls: structuredClone(this.calls),
      result: { type: 'result', failure },
    };
    return {
      tape,
      mode: this.mode,
      violation: this.violation,
      consumed: this.cursor,
      remaining: Math.max(0, (this.source?.calls.length ?? this.cursor) - this.cursor),
    };
  }
}
export interface Run {
  mode?: Mode;
  tape: Tape;
  violation: TapeBoundaryError | null;
  consumed: number;
  remaining: number;
}
export type Orchestration = (session: Session) => unknown | Promise<unknown>;
export async function record(
  orchestration: Orchestration,
  snapshotId?: string,
  agentName?: string,
): Promise<Tape> {
  const run = await new Session({
    mode: 'live',
    ...(snapshotId === undefined ? {} : { snapshotId }),
    ...(agentName === undefined ? {} : { agentName }),
  }).run(orchestration);
  if (run.violation) throw run.violation;
  return run.tape;
}
/** Baseline checks are shared by in-process SDK and isolated CLI verification. */
export function judgeBaseline(tape: Tape, run: Run): VerdictResult | null {
  validateTape(tape);
  if (
    tape.header.incomplete ||
    tape.header.scrubbed ||
    tape.header.redaction ||
    (run.mode !== undefined && run.mode !== 'full')
  )
    return {
      verdict: 'cannot_reproduce',
      message:
        'Redacted, incomplete or exploratory evidence cannot certify a fix; use the original complete private tape',
    };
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
  if (
    tape.header.incomplete ||
    tape.header.scrubbed ||
    tape.header.redaction ||
    (run.mode !== undefined && run.mode !== 'full' && run.mode !== 'partial')
  )
    return {
      verdict: 'cannot_judge',
      message: 'Redacted, incomplete or exploratory evidence cannot certify a fix',
    };
  if (!tape.result.failure)
    return { verdict: 'cannot_reproduce', message: 'Baseline tape has no failure to verify' };
  if (run.violation)
    return {
      verdict: 'cannot_judge',
      callName: run.violation.callName,
      message: run.violation.message,
      ...(run.violation.diagnostic ? { diagnostic: run.violation.diagnostic } : {}),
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
  mode: 'full' | 'partial' = 'full',
): Promise<VerdictResult> {
  if (mode !== 'full' && mode !== 'partial')
    return {
      verdict: 'cannot_judge',
      message: 'Fix verification requires full or partial mode; counterfactual is exploratory only',
    };
  let source: Tape;
  let original: Run;
  try {
    validateTape(tape);
    source = structuredClone(tape);
    original = await new Session({ mode: 'full', tape: source, profile }).run(baseline);
  } catch (error) {
    return { verdict: 'cannot_reproduce', message: String(error) };
  }
  const baselineVerdict = judgeBaseline(source, original);
  if (baselineVerdict) return baselineVerdict;
  const next = await new Session({ mode, tape: source, profile }).run(candidate);
  return judgeCandidate(source, next);
}

export function exactKeys(value: unknown, expected: string[]): void {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected tape record object');
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
    throw new Error('Expected plain tape record');
  if (Object.getOwnPropertySymbols(value).length)
    throw new Error('Symbol tape fields are unsupported');
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value)))
    if (descriptor.get || descriptor.set || !descriptor.enumerable)
      throw new Error('Accessors and hidden tape fields are unsupported');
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
  validateHeader(tape.header);
  exactKeys(tape.result, ['type', 'failure']);
  if (tape.calls.length > MAX_CALLS) throw new Error('Maximum recorded call count exceeded');
  if (
    Object.keys(tape.calls).length !== tape.calls.length ||
    Object.keys(tape.calls).some((key, i) => key !== String(i))
  )
    throw new Error('Sparse or decorated call arrays are unsupported');
  validateFailure(tape.result.failure);
  tape.calls.forEach((call, seq) => validateCall(call, seq, tape.header.structuralVersion ?? 1));
}
export function validateHeader(header: Header): void {
  exactKeys(header, [
    'type',
    'version',
    'snapshotId',
    ...[
      'integrity',
      'storage',
      'structuralVersion',
      'agentName',
      'scrubbed',
      'redaction',
      'incomplete',
    ].filter((key) => Object.hasOwn(header, key)),
  ]);
  if (
    header.type !== 'header' ||
    header.version !== 1 ||
    !(header.snapshotId === null || typeof header.snapshotId === 'string')
  )
    throw new Error('Invalid tape header');
  if (
    Object.hasOwn(header, 'agentName') &&
    (typeof header.agentName !== 'string' || !header.agentName)
  )
    throw new Error('Invalid agent name');
  if (Object.hasOwn(header, 'integrity') && header.integrity !== 'chain-sha256')
    throw new Error('Unsupported integrity format');
  if (Object.hasOwn(header, 'storage') && header.storage !== 'sidecar-v1')
    throw new Error('Unsupported storage format');
  if (Object.hasOwn(header, 'structuralVersion') && header.structuralVersion !== 2)
    throw new Error('Unsupported structural version');
  if (Object.hasOwn(header, 'incomplete') && header.incomplete !== true)
    throw new Error('Invalid incomplete flag');
  if (Object.hasOwn(header, 'scrubbed') && header.scrubbed !== true)
    throw new Error('Invalid scrubbed flag');
  if (header.scrubbed && !header.redaction)
    throw new Error('Scrubbed tape requires a redaction manifest');
  if (Object.hasOwn(header, 'redaction')) {
    const r = header.redaction!;
    exactKeys(r, ['rules', 'count', 'policyVersion']);
    if (
      !Array.isArray(r.rules) ||
      !r.rules.every((x) => typeof x === 'string') ||
      !Number.isSafeInteger(r.count) ||
      r.count < 0 ||
      r.policyVersion !== '1'
    )
      throw new Error('Invalid redaction manifest');
  }
}
export function validateResult(result: Result): void {
  exactKeys(result, ['type', 'failure']);
  if (result.type !== 'result') throw new Error('Invalid result');
  validateFailure(result.failure);
}
export function validateCall(call: Call, seq: number, version = 1): void {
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
  const digest = hashes(call.kind, call.name, call.input, version);
  if (call.inputHash !== digest.inputHash || call.structuralHash !== digest.structuralHash)
    throw new Error('Invalid input hashes');
  validateOutcome(call.outcome);
}
export {
  sealTape,
  parseTape,
  writeTape,
  readTape,
  iterateTape,
  verifyTapeFile,
  traceDiffFiles,
  writeTapeRecords,
  archiveTape,
  restoreArchive,
} from './io.js';
export type { TapeRecord, TapeIOOptions } from './io.js';

export interface Divergence {
  agentName?: string;
  route?: string[];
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
  const route: string[] = [];
  const identity = left.header.agentName ? { agentName: left.header.agentName } : {};
  if (canonical(left.header) !== canonical(right.header))
    return {
      ...identity,
      route: [],
      step: -1,
      field: 'header',
      left: clone(left.header) as unknown as Json,
      right: clone(right.header) as unknown as Json,
    };
  for (let step = 0; step < Math.max(left.calls.length, right.calls.length); step++) {
    const a = left.calls[step],
      b = right.calls[step];
    route.push((a ?? b)!.name);
    if (route.length > 3) route.shift();
    if (!a || !b)
      return {
        ...identity,
        route: [...route],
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
          ...identity,
          route: [...route],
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
      ...identity,
      route: [...route],
      step: left.calls.length,
      field: 'result',
      left: left.result as unknown as Json,
      right: right.result as unknown as Json,
    };
  return null;
}
export { scrubTape, REDACTION_RULES } from './scrub.js';
export {
  encodeBinary,
  decodeBinary,
  boundaryPath,
  collectLlmStream,
  requireMcpSuccess,
} from './adapters.js';

export {
  FileSession,
  prepareTape,
  verifyFile,
  recordFile,
  recoverJournal,
  type BoundarySession,
  type FileOrchestration,
  type FileRun,
} from './file-session.js';
export {
  parallelCalls,
  streamLlm,
  openAiChat,
  anthropicMessages,
  mcpTool,
  FileOverlay,
} from './integrations.js';
