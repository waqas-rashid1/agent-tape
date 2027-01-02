# Changelog

All notable changes are documented here, following Keep a Changelog and Semantic Versioning.

## [Unreleased]

### Added

- Add an offline partial replay example showing live candidate model callbacks with frozen tool and baseline callbacks.
- Add an offline file overlay example showing when a parser fix can be verified and why an extra observation gives `cannot_judge`.
- Add an offline counterfactual example showing exploratory outcome overrides without claiming a verified fix.
- Add an offline parallel task group example showing ordered success and failure envelopes with zero callbacks during full replay.
- Add an offline pull-stream cancellation example demonstrating `streamLlm` `next`/`return` recording and zero live source openings during frozen replay.
- Add an offline binary tool example preserving non-text bytes with `encodeBinary` and `decodeBinary` envelopes during capture and frozen replay.
- Add an offline tagged failure example demonstrating stable `tagFailure`/`failureSignature` identity across message changes and divergence when `assertionId` or `span` changes.
- Add an offline scrubbed sharing copy example demonstrating immutable source capture, redaction metadata without secret output, and `verifyFile` returning `cannot_reproduce` before invoking either orchestration.

### Fixed

- Mark terminal TraceDiff values that are shortened to 240 characters with `… [truncated]`.
- Accept `--help` and `-h` immediately after a known CLI subcommand, without reading inputs or running an agent.
- Use `npx --no-install agenttape` in init guidance and GitHub Markdown reproduction commands.

## [0.4.0] - 2026-12-27

### Fixed

- Close unrecorded overlay observations: direct instance read/write/remove/list/snapshot are removed; bound asynchronous list/snapshot join recorded filesystem ports. Migrate callers and recapture runs that used unrecorded observations.
- Name leftover journals and provide an inspection-only recovery command without overwriting evidence.
- Reject existing tape/blob symlinks on platforms without O_NOFOLLOW, documenting residual races; reject non-Uint8Array byte stream chunks.
- Correct landing docs to published 0.3.0, distinguish in-memory capture from journaled file capture, and guard against stale contract claims.

### Added

- Opt-in file-backed CLI record/verify and inspection-only recover, retaining default in-memory behavior, isolated workers, baseline-first verification and sticky violations.
- Regression coverage for overlay observation, journal retry, session lifecycle, sidecars, byte chunks, symlink refusal, all CLI verdicts and evidence above 64 MiB.

### Changed

- SDK file verification shares one validated snapshot and drains/rechecks each replay seal; in-memory verification shares one private deeply frozen copy.

## [0.3.0] - 2026-12-27

### Fixed

- Accept npm 12 workspace pack results in package smoke tests and release archive generation, while retaining npm 10/11 compatibility. Reported by [@Anshieee in #13](https://github.com/waqas-rashid1/agent-tape/pull/13).

### Added

- Configurable offline recording/replay benchmark with separate seal/parse timings, process memory snapshots and zero-live-callback assertions.
- file-backed SDK capture/replay and inspection-only crash-journal recovery. Incomplete recovered evidence cannot certify fixes.
- explicit parallel groups, pull-based JSON/byte streams with frozen cancellation, and an isolated filesystem overlay port.

- Golden retry and tagged-failure fixtures contributed by @senarais in #20.

- Local MCP wrapper example showing successful and failed tool calls, frozen replay, and strict matching without credentials.

## [0.2.0] - 2026-12-25

### Added

- Streaming JSONL iteration, atomic record writing, integrity-only verification and file TraceDiff; optional per-record hash chains, payload sidecars and native zstd archives.
- Structured mismatch diagnostics, match alias, guarded partial-mode fix verification and adversarial Vitest fixtures.
- Redaction manifests and separate resealed sharing copies that cannot certify fixes.
- Terminal, JSON, quiet, GitHub Markdown and self-contained HTML TraceDiff outputs.
- Init/doctor onboarding, explicit binary/path/MCP/collected-stream helpers, reproducible benchmarks and security/compatibility documentation.

### Changed

- Preserve v0.1.1 tape compatibility and strict, ordered matching in v0.2.0.
- Remove whole-tape canonical string duplication during validation and session snapshotting; retain JSON boundary validation.

### Fixed

- Pass explicit local tarball paths to npm publish so newer npm versions do not interpret artifacts/filename as GitHub repository shorthand.

## [0.1.1] - 2026-12-24

### Changed

- README, installation guides and roadmap now reflect verified GitHub/npm availability and distinguish the remaining OIDC publication gate.

- Update pinned GitHub Actions, TypeScript to 7.1.2 and Prettier to 3.10.3. Explicitly load Node types and retain the Node 22 type baseline.
- Prepare the first automated OIDC release; retain exact matching SDK/CLI versions.

## [0.1.0] - 2026-12-24

### Added

- TypeScript `@agent-tape/core` with six generic I/O wrappers, live capture, full/partial/counterfactual replay and strict-default matching.
- Portable SHA-256-sealed JSONL tapes, stable failure signatures and first-divergence TraceDiff.
- Baseline-first verification with all five honest verdicts and persistent boundary violations.
- `agenttape` CLI, synthetic parser-fix example, eval bridge specification and explicit CLI stub.
- Regression tests, Node 22/24 CI and Apache-2.0 community documentation.

### Changed

- Live capture preserves original exceptions; new tapes retain native error prototypes and JSON error fields for faithful retry/error handling. Custom error subclasses have distinct failure fingerprints.

- Package scope changed from the original proposal to @agent-tape/\*, matching the owner-created npm organization agent-tape. CLI and tape extension are unchanged.

- CLI execution now uses a separate worker per orchestration, with deadlines, bounded logs and JSON-only stdout.
- Tape publication is atomic and refuses overwrite; readers enforce size, call-count, JSON-depth and UTF-8 limits.
- Runtime validation rejects lossy accessors/hidden properties and invalid profiles/patches.
- Verification snapshots source evidence to prevent caller-owned tape mutations changing the candidate world.
- Source/install/workflow/release/API documentation and contributor onboarding expanded.
- Package installation and declarations verified in an unrelated offline consumer; release assets include package READMEs/source/licenses.
- Cross-platform CI, pinned GitHub Actions, formatting checks and dependency updates added.

### Known limitations

- Sequential awaited JSON calls only; no automatic SDK adapters, streaming capture or filesystem overlay.
- In-memory complete-run recording; no crash recovery journal.
- Frozen I/O verifies orchestration behavior, not newly executed repository tests.
