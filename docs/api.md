# API reference

All exports are ESM from `@agent-tape/core`. The package includes TypeScript declarations. Boundary values must be finite, lossless JSON; return null for void and encode binary explicitly.

## Capture

`record(orchestration, snapshotId?) → Promise<Tape>` invokes `orchestration(session)` with live boundaries and returns a tape containing successful or failed outcomes and the final failure. Boundary protocol violations reject recording. Optional snapshot IDs are metadata only. Data stays in memory until the completed tape is written; there is no crash journal.

`session.wrapLlm(name, fn, context?)`, `wrapTool`, `wrapMcp`, `wrapShell`, `wrapFs` and `wrapGit` each return an async JSON-input → JSON-output function. They do not implement or intercept I/O automatically. `context` accepts optional stable `routeSuffix` and `assertionId`. Execute boundaries sequentially and await them. Nested/concurrent calls and calls still pending when orchestration returns invalidate the run; completed promises alone cannot prove that application code awaited them.

```ts
const read = session.wrapFs('fs.read-text', async (input: { path: string }) => {
  const fs = await import('node:fs/promises');
  return fs.readFile(input.path, 'utf8');
});
const text = await read({ path: 'src/index.ts' });
```

## Replay

`new Session({ mode, tape?, profile?, overrides?, snapshotId? })` creates a single-use session. Invoke `await session.run(orchestration)` to obtain a `Run` containing `tape`, `violation`, `consumed`, and `remaining`.

- `live`: capture; a source tape is forbidden.
- `full`: frozen model and tools.
- `partial`: live model, frozen tools; requests must still match the selected profile.
- `counterfactual`: frozen outcomes with optional zero-based step replacements, such as `{ 0: { ok: true, value: 'replacement' } }`.

`profile` is `strict` by default. `structural` is an explicit relaxation; see README for the exact normalization rules. Wrong mode/profile values are rejected at runtime. Overrides must be an object, reference existing steps, and be used only in counterfactual mode. To change a tool outcome use a full replacement outcome envelope; patches are not filesystem mutations.

## Verification

`verify(tape, baseline, candidate, profile = 'strict') → Promise<VerdictResult>` first reproduces the baseline, then judges the candidate with full frozen I/O. It snapshots its input tape. In-process SDK calls share module/global state and have no built-in orchestration timeout; use the CLI when separate processes and deadlines are needed.

Results contain `verdict` and `message`; unrecorded calls also include exact `callName`. Verdicts: `still_failing`, `fixed`, `diverged`, `cannot_judge`, `cannot_reproduce`. Only a baseline with a reproducible recorded failure can support `fixed`. All recorded calls must be consumed, and no boundary violation may occur. Counterfactual overrides are intentionally unavailable to verification.

`judgeBaseline(tape, run)` returns an unverifiable-baseline verdict or null; `judgeCandidate(tape, run)` classifies a completed candidate run. These low-level helpers power isolated CLI execution. They require a genuine `Run` from a Session and a prior successful baseline check; they are not validation for arbitrary user-supplied run objects.

## Failures

`failureSignature(errorClass, span, routeSuffix = '', assertionId = null)` returns a stable descriptor and fingerprint. `tagFailure(error, span, context?)` attaches this identity to an Error before it is thrown. Untagged orchestration failures use span `orchestration`. Messages and stacks are excluded from the signature.

`TapeBoundaryError` carries the exact `callName`. Sessions retain violations even when the agent catches the thrown error. Live capture rethrows the original exception after recording it. Replay restores Error, TypeError, RangeError, ReferenceError, SyntaxError, URIError and EvalError prototypes for new tapes, plus the public name/message, failure identity and enumerable JSON properties (for example code, errno, path and syscall). Custom prototypes, inherited properties, stacks and cause chains are not restored. Non-Error throws are not portable error contracts; prefer Error objects or explicit JSON error outcomes. Unsupported enumerable error metadata fails recording instead of being silently discarded. Legacy v1 error records without builtinType retain their generic Error replay behavior.

## Persistence and comparison

- `writeTape(path, tape)`: atomic, no-overwrite write of a `.tape.jsonl` file; syncs a private temporary file before publishing it using an exclusive hard link. The destination filesystem must support hard links.
- `readTape(path)`: bounded read, fatal UTF-8 decoding, integrity/schema validation.
- `sealTape(tape) → string`, `parseTape(text) → Tape`: in-memory serialization/parsing.
- `validateTape(tape)`: validates schema, sequence, input hashes and failure identities.
- `canonical(value)`: deterministic JSON; rejects lossy types, cycles, excessive nesting, accessors and hidden properties.
- `traceDiff(left, right)`: first changed header, call, field or final result; null when equal. Steps are zero-based; header differences use -1. Boundary differences include callName and kind from the left call (or right call when the left is missing).

Limits: `MAX_TAPE_BYTES` = 64 MiB for in-memory string APIs and the default materialized reader; streaming APIs default to 512 MiB decoded data with a 64 MiB line cap, `MAX_CALLS` = 100000, `MAX_JSON_DEPTH` = 100. Recording buffers data in memory; these bounds are not an operating-system memory quota. Seals are unkeyed integrity checks, not authenticity signatures. Treat artifacts as sensitive.

## v0.2.0 additions

See the [v0.2.0 upgrade contract](upgrade-0.2.md) for new APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work. v0.2.0 is published; existing v1 tape behavior is preserved.

For v0.3.0 source APIs, read the [disk sessions, journals and integration contract](upgrade-0.3.md).
