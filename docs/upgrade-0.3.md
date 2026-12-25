# v0.3.0 source contract

These additions are under development. The public npm release is v0.2.0. Build the source checkout to try v0.3.0; do not install a version that has not been published.

## File-backed sessions

`recordFile(path, orchestration, options?)` captures each completed boundary into a private `path + '.journal'`, fsyncs it before returning the outcome, and publishes a sealed tape atomically only when the orchestration completes. A recorded application failure is a completed recording; protocol/storage failures retain the journal and reject publication. Existing destinations are refused before executing the orchestration. Durability adds per-call disk latency. Default decoded size is 512 MiB, record size 64 MiB, call count 100000.

`verifyFile(path, baseline, candidate, {profile?, mode?, maxBytes?, maxLineBytes?})` snapshots and validates the entire source before executing callbacks, then checks baseline and candidate with the same verdict engine. Full mode freezes every callback; partial mode makes LLM callbacks live. The snapshot expands sidecars into a private standalone file. Each boundary uses the existing Session matcher and error codec; no unordered lookup is introduced.

`FileSession.replay(path, options)` returns `{session, dispose}`. Always dispose in a finally block. `await session.run(orchestration)` returns a compact `FileRun`: its `tape.calls` is intentionally empty; `recordedCalls`, `modelCalls`, `consumed` and `remaining` describe the executed run. This is a run summary, not a complete new tape for TraceDiff. Use captured tapes for comparison. Memory is bounded by the largest boundary plus file buffers, excluding data retained by the user's orchestration. Preflight requires disk space proportional to the tape; full replay still pays validation and disk-read latency. SDK orchestration is in-process; use CLI workers for deadlines and module-state separation.

```js
import { recordFile, verifyFile } from '@agent-tape/core';
await recordFile('failure.tape.jsonl', baseline, { chain: true });
console.log(await verifyFile('failure.tape.jsonl', baseline, candidate));
```

CLI: add `--disk` to record, replay or verify. Disk verification uses separate baseline/candidate workers and passes paths/compact summaries instead of whole tapes over IPC. Temporary worker directories are cleaned after normal exit or timeout. Counterfactual remains an in-memory exploratory mode; it cannot certify fixes.

## Recovery without re-running effects

`agenttape recover interrupted.tape.jsonl.journal recovered.tape.jsonl` and `recoverJournal()` preserve complete journal records, discard only an unterminated final line, and reject corrupt complete records. They never execute the agent or resume a shell/network operation. The output has `incomplete: true` and cannot certify fixes, even if the journal happened to contain a final result. A crash between an external effect and its journal write leaves an unknown effect; automatic resumption would be unsafe. Keep journals private like tapes. Use a fresh recording for certification.

The optional incomplete header is accepted by v0.3 readers; older readers reject it rather than treating recovered data as a valid fix. Existing v1 tapes remain unchanged and supported.

## Explicit parallel groups

`parallelCalls(session, kind, groupName, tasks, concurrency = 8)` executes independent tasks concurrently inside one recorded boundary. Tasks contain `{name, input, run}`. Inputs include the complete ordered task list and concurrency; results are an ordered array of Outcome envelopes, including recorded error metadata. The default limit is eight simultaneous tasks, configurable from 1 to 64; there may be at most 10000 tasks. All workers settle before the boundary returns or throws. Full replay executes zero task callbacks. Partial mode runs groups of kind `llm` live and freezes other groups.

This is concurrency within an explicit operation, not support for arbitrary interleaving of wrappers. Do not put nested session wrappers in tasks or use task completion order as an unrecorded input. Individual task side effects must be independent; all relevant task configuration belongs in input. Tool and model groups must be separate to preserve partial-mode semantics.

## Pull-based streams

`streamLlm(session, name, input, source, options?)` returns an async iterable. Each pull records `name.next` with the complete request and chunk index; outcomes carry a chunk or EOF and monotonic elapsed milliseconds. Cancellation records `name.return` and closes the live iterator. Frozen replay never opens the source, and changes in consumption/cancellation leave tape bounds. This preserves backpressure and application-visible chunks, not HTTP framing, socket timing or transport retries outside the adapter.

Options include `maxChunks` (10000), `maxBytes` (16 MiB), a monotonic `clock`, and `replayTiming` (false). Timing replay uses recorded intervals capped at 60 seconds per delay; it is not a real-time guarantee. Stream iteration and other wrapper calls remain sequential. Use `collectLlmStream` when a single completed-stream value is preferable.

## Integration helpers and virtual files

`openAiChat(session, client, name?)` wraps `client.chat.completions.create`; `anthropicMessages` wraps `client.messages.create`. Pass the entire request, including model, messages and generation settings. These dependency-free adapters infer request and response types from SDK-shaped clients while validating JSON at runtime; normalize provider-specific non-JSON objects explicitly. Construct clients without top-level external effects. For SDK streaming, supply its async iterable through `streamLlm` instead of the JSON completion adapter.

`mcpTool(session, server, tool, call, throwOnError = true)` returns an arguments-to-result function and records server, tool, arguments and error-handling policy. Protocol `isError` responses throw with retained JSON content when requested. The [community MCP example](mcp-example.md) demonstrates the underlying generic wrapper.

`new FileOverlay(initialFiles)` is an isolated virtual filesystem of relative POSIX paths. It exposes read/write/remove/list/snapshot; `bind(session)` supplies wrapped read/write/remove methods. Writes apply only after the boundary matches. Binary bytes are encoded explicitly and callers receive copies. No host filesystem access, shell interception, symlinks, directory metadata or sandboxing is provided. Use this adapter only where your orchestration explicitly accepts a filesystem port. Frozen reads still return recorded bytes. Run changed repository tests live separately.

See [integration examples](../examples/integrations.mjs), [retry fixtures](../test/golden-retries.vitest.mjs) and the readiness regression suite for executable contracts.

## Configuration and maintenance

`agenttape verify` loads `agenttape.config.json` when no paths are supplied. `--config FILE` works with record/replay/verify without positional paths. Baseline/candidate/tape paths resolve relative to the config; flags override its match profile. Unknown keys, symlink files, non-regular files, invalid UTF-8 and files larger than 16 KiB fail. Configs name executable agent modules: inspect them before running. No environment expansion or executable config is supported.

CI tests npm 10/11/12 package formats, Node 22/24 and Linux/macOS/Windows, runs dependency auditing including development dependencies, and includes a pinned CodeQL workflow. Documentation checks compare current install examples and release-status wording with docs/versions.json. Update the published version only after registry publication succeeds. Repository security updates and automatic deletion of merged branches are enabled; required independent review remains intact.
