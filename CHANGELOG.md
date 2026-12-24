# Changelog

All notable changes are documented here, following Keep a Changelog and Semantic Versioning.

## [Unreleased]

### Added

- TypeScript `@agenttape/core` with six generic I/O wrappers, live capture, full/partial/counterfactual replay and strict-default matching.
- Portable SHA-256-sealed JSONL tapes, stable failure signatures and first-divergence TraceDiff.
- Baseline-first verification with all five honest verdicts and persistent boundary violations.
- `agenttape` CLI, synthetic parser-fix example, eval bridge specification and explicit CLI stub.
- Regression tests, Node 22/24 CI and Apache-2.0 community documentation.

### Known limitations

- Sequential awaited JSON calls only; no automatic SDK adapters, streaming capture or filesystem overlay.
- In-memory complete-run recording; no crash recovery journal.
- Frozen I/O verifies orchestration behavior, not newly executed repository tests.
