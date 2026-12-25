# v0.2.0 upgrade contract (unreleased)

This branch extends v0.1.1; it is not an npm release announcement. The published version remains v0.1.1 until the protected release workflow publishes a new version. Existing v1 tapes retain their hashes, normalization and replay semantics.

## Streaming and storage

`iterateTape(path)` yields validated header/call/result records one at a time. Consume it to completion before trusting the records: the final seal has not been checked at the first yield. Do not execute effects based on provisional records. `verifyTapeFile(path)` consumes the entire stream with bounded memory. `traceDiffFiles(a, b)` also drains both inputs after finding a difference, rejecting corrupt trailers instead of returning an apparently valid early difference.

`writeTapeRecords(path, iterable, options)` accepts synchronous or asynchronous record sources and publishes atomically after schema validation and fsync. `writeTape(path, tape, options)` delegates to it. Memory overhead is bounded by the largest record plus fixed buffers, except where the caller retains records. Stream operations default to 512 MiB decoded data, 64 MiB per record and 100000 calls. Override limits explicitly through `TapeIOOptions`; do not disable limits for untrusted artifacts.

`readTape` now parses incrementally but returns a materialized Tape and retains a 64 MiB default cap; explicit `maxBytes` can raise it. Session recording/replay and worker IPC still retain tapes in memory. They are **not O(1)-memory replay APIs**. For 500 MiB evidence use streaming integrity/diff/archive operations. A disk-backed replay session with authenticated lazy outcomes remains future work.

Replay already uses a contiguous cursor (`calls[seq]`), an O(1) lookup. A key-based search would add memory and could hide reordered calls. Exact order and FIFO handling of identical repeated calls remain mandatory.

Optional `--deduplicate` stores large strings inside inputs/outcomes (including repeated system prompts) and large complete payloads without large string leaves under `<tape>.blobs/<sha256>.json`. The tape carries digest references, not arbitrary file paths. Copy the directory together with the tape. Payload bytes are checked on every read; missing or edited blobs fail closed. Identical large string leaves deduplicate across different requests, and identical complete payloads deduplicate when they contain no large string leaves. Arbitrary substrings within different strings do not. Failed writes can leave unreferenced blobs; there is no automatic garbage collector. File/ancestor races require a trusted local directory.

`agenttape archive input.tape.jsonl output.zst` expands sidecars into a standalone tape before native zstd compression. `agenttape restore output.zst restored.tape.jsonl` bounds decompressed bytes and validates the tape before publishing. zstd requires Node 22.15+ or Node 24; normal tape operations retain Node 22 support. Both commands refuse overwrites.

## Matching and evidence

`--match strict|structural` aliases the existing `--profile` option. Strict remains the default. Do not supply both flags. Legacy structural v1 removes timestamps and LLM system messages/prose exactly as before. New SDK captures can explicitly select `new Session({mode: 'live', structuralVersion: 2})`; v2 additionally removes `requestId`/`request_id`. The optional header selects normalization, so existing tapes are never silently rehashed under new rules. User prompts, model configuration, paths and tool arguments remain exact, including whitespace.

Mismatch diagnostics include step, expected and actual boundary, JSON pointer of the first changed field, and a conservative partial-mode suggestion. Diagnostics include recorded inputs, so treat them with the same confidentiality as tapes.

`verify TAPE BASELINE CANDIDATE --mode partial --match structural` reproduces the baseline in full mode, then calls the candidate model live while freezing tools. Use it for system-prompt experiments within structural matching. Changed user prompts, models and tool arguments still require a new matching recording. `full` verifies parsers/orchestration against frozen outputs; it cannot evaluate a changed prompt response. `counterfactual` remains exploratory and cannot certify a fix. The SDK `verify` accepts the candidate mode as its fifth argument.

The adversarial suite measures false positives against declared fixtures, not against every possible program. A successful candidate can still contain bad business logic or swallow an application error intentionally. AgentTape has no independent correctness oracle and cannot prove arbitrary application correctness. Run live tests and application assertions separately.

## Integrity and redaction

`agenttape verify TAPE` checks file integrity only, reporting `valid`, never `fixed`. With `record ... --chain`, each body record includes `prevHash`; the first points to 64 zeroes, subsequent values hash the preceding exact UTF-8 line including newline. The seal also includes `rootHash`, while its legacy digest still covers all body bytes. No chain field is required in old tapes. This is tamper evidence, not authenticated origin; anyone who can rewrite a tape can reseal it.

`agenttape scrub INPUT OUTPUT` creates a separate sharing copy, marks `scrubbed: true`, records `{rules, count, policyVersion}` in the header, recomputes affected input/failure fingerprints, and seals a new chain. Rules cover known provider tokens, AWS access IDs, bearer credentials, credential URLs, email addresses, private-key blocks, common env assignments and sensitive JSON keys. Nested JSON strings and recognizable base64 encodings are inspected with bounded recursion. Malformed schemas, excessive encoding nesting and sensitive object keys fail instead of producing a partially transformed tape.

Redaction recognizes patterns; it is not a guarantee that every secret has been found. Unknown formats, embedded encoded substrings and arbitrary encrypted data are not decoded. Inspect sharing copies and prefer capture-time allowlists. Redacted evidence cannot certify a fix even when it contains zero recognized secrets. Original private tapes remain necessary for verification.

## TraceDiff and onboarding

`diff A B` keeps JSON when stdout is redirected; terminals get compact colored text (respecting NO_COLOR). `--json` forces machine output, `--quiet` gives one line, and `--format github-md` produces a Markdown summary for copying into a PR or writing to `$GITHUB_STEP_SUMMARY`. It does not post comments. Dollar savings are explicitly unmeasured; no provider prices or token counts are invented.

`--html report.html` produces a self-contained offline report with two timelines, step slider, collapsible payloads, a first-divergence button, copyable local-file step links and two-file drag/drop. It embeds recorded payloads; treat the report as sensitive. It uses text nodes for data and a script-hash CSP with no network access. Combined embedded input is limited to 32 MiB; dropped files are limited to 16 MiB each and cannot use sidecars. Dropped files get seal/chain/basic-call checks, not the CLI's complete schema checks. The viewer is for inspection, not certification. `record ... --agent-name repo-fixer` adds optional agent metadata; old tapes display as unnamed. Calls retain their exact boundary names. A copied file URL only works where that file is accessible.

`init [directory]` writes an explicit reference config, fake-model baseline/candidate, Vitest snippet and GitHub workflow. It never overwrites files or changes dependencies. The sample config documents paths; it is not implicitly read by the CLI. Run the displayed commands after installing matching packages and committing a lockfile. `doctor [directory]` reports Node support, Git SHA, a hash of scanned source files, tape permission warnings and possible unwrapped child_process/fetch calls with line numbers. The scan is heuristic (including comments), excludes dependency/build directories and symlinks, and reports truncation at 2000 files/16 MiB. It is not a sandbox or static proof that I/O is wrapped.

`collectLlmStream` collects JSON chunks with monotonic elapsed times inside a normal wrapper. It preserves order/timing metadata but does not recreate a live streaming transport or sleep on replay. `encodeBinary`/`decodeBinary` preserve bytes explicitly; `boundaryPath` normalizes only with an explicit platform and absolute cwd. `requireMcpSuccess` makes protocol `isError` results into recorded errors with retained JSON content. Concurrent calls and unawaited operations remain unsupported.

## Scope decisions

No proxy/gateway package is added: it was optional in this request and remains outside the project's initial gateway non-goal. No servers or runtime dependencies are introduced. Vitest is a development dependency. No branch protections are weakened, and no v0.2.0 publication is performed as part of this upgrade.
