# Changelog

All notable changes are documented here, following Keep a Changelog and Semantic Versioning.

## [Unreleased]

### Added

- Dependency-free MCP replay example contributed in PR #13.
- File-backed sessions and CLI `--disk`, durable capture journals and inspection-only recovery.
- Pull-based LLM streams, explicit parallel task groups, provider-shaped adapters and virtual filesystem ports.
- Config-driven commands, golden error/retry tapes, configurable benchmarks and npm 10/11/12 CI.
- CodeQL and release-documentation consistency checks.

### Fixed

- npm 12 keyed workspace pack output is accepted alongside npm 10/11 arrays.
- Terminal TraceDiff retains agent identity and route for result and missing-call differences.
- Public installation documentation identifies v0.2.0 separately from v0.3.0 source work.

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
