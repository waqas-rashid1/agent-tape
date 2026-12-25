# Integration and fidelity contract

Export `async function run(session)` from an ESM module for CLI use. The CLI imports that module and invokes it once per run. All provider construction, tool execution, shell commands and filesystem access that can cause I/O must live inside wrapped callbacks. Imports must be side-effect-free. Full mode invokes no wrapped live callback, but cannot intercept unwrapped network traffic, clocks, randomness, module initialization or subprocesses.

Each wrapper takes an exact stable call name, a JSON-input → JSON-output callback, and optional `{ routeSuffix, assertionId }`. Call arguments must include everything that can affect the result: model configuration, messages, tool schema, cwd, argv, relevant environment, filesystem path/encoding, Git options and MCP server/tool identity. Use redacted/allowlisted environment values instead of entire environment dumps. Redaction must happen before the boundary and must be consistent between capture and replay.

Names distinguish ports; examples: `shell.npm-test`, `fs.readFile`, `git.status`, `mcp.github.search`, `model.responses`. All six wrappers use the same matcher; they do not spawn a shell, implement a filesystem overlay, connect MCP or invoke an SDK for you. Return exit status/stdout/stderr from shell callbacks and convert nonzero statuses to orchestration failures when relevant. Otherwise the shell result is successful JSON, not an exception.

Calls must be sequential and awaited. Nested wrappers, concurrent calls, unsupported input/output values and calls still pending when orchestration returns invalidate a run. Application code must await every boundary; completed promises alone cannot prove that it did so. Sessions are single-use. JSON arrays and plain objects are supported; encode Buffer/Uint8Array as base64, Date as an explicit string, undefined as null, and streams as collected data. Capture preserves original exceptions. New recordings preserve supported built-in error prototypes, public name/message, stable failure identity and enumerable JSON fields such as code/errno/path/syscall. Custom prototypes, stacks, inherited fields and cause chains are not replayed. Unsupported enumerable metadata invalidates recording; normalize SDK-specific error objects or return an explicit JSON error result when needed. Non-Error throws are not a portable error contract. Use public error names/codes or explicit JSON results for custom-error control flow.

Use `tagFailure(error, 'parser.answer', { routeSuffix: '/answer', assertionId: 'answer-type' })` for stable application failure identity. Unannotated orchestration errors use span `orchestration`. A thrown wrapper error retains its boundary span.

The [local MCP example](mcp-example.md) shows how to record and replay tool responses without credentials.

## Cross-branch verification

Build baseline and candidate modules in separate worktrees or separate output directories, with their own dependencies. Give the CLI their absolute module paths:

```sh
npx agenttape verify failure.tape.jsonl /baseline/dist/agent.mjs /candidate/dist/agent.mjs
```

Both modules must export `run(session)`. The CLI loads baseline and candidate in separate child processes so module/global state does not leak between those runs. SDK verify() is in-process and does share module/global state. Neither mode is a permissions sandbox: keep runs pure apart from wrapped boundaries and use restricted runners for untrusted code. Baseline and candidate must remain available independently; do not overwrite baseline build outputs with candidate code. AgentTape does not automatically check out branches.

First the baseline must consume its calls and reproduce its failure signature. Then the candidate must stay within the same call sequence and matching policy. Removing recorded calls is conservatively divergent. An early successful return is not proof of a fix if it skips calls. Unknown calls and changed inputs are `cannot_judge`, even if caught. `fixed` is limited to behavior under frozen I/O: a tool/test error cannot be re-evaluated against changed repo contents without a new live capture. Never describe frozen successful tests as fresh test evidence.

## Counterfactuals

SDK: `new Session({ mode: 'counterfactual', tape, overrides: { 0: { ok: true, value: 'replacement' } } })`.

CLI: `agenttape replay failure.tape.jsonl agent.mjs --mode counterfactual --overrides patches.json`.

`patches.json` maps zero-based call indices to full replacement outcome envelopes. Both model overrides and tool patches replace complete JSON outcomes; they are not filesystem patches or JSON Patch operations. Requests still must match, and indices outside the tape are rejected. Counterfactual runs do not emit fix verdicts. `verify` intentionally accepts no overrides or live replay mode.

## v0.2.0 additions

See the [v0.2.0 upgrade contract](upgrade-0.2.md) for new APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work. v0.2.0 is published; existing v1 tape behavior is preserved.

For v0.3.0 source APIs, read the [disk sessions, journals and integration contract](upgrade-0.3.md).
