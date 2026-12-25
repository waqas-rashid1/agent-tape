# Architecture and contribution map

AgentTape wraps existing orchestration I/O. The user owns the agent loop; AgentTape owns matching, portable evidence and verdict rules.

```mermaid
flowchart LR
  A[User orchestration] --> B[Named JSON boundary]
  B --> C{Session mode}
  C -->|Live boundary| D[Existing SDK or tool]
  C -->|Frozen boundary| E[Recorded outcome]
  D --> F[Tape calls and final result]
  E --> F
  F --> G[Seal and local artifact]
  G --> H[Baseline reproduction]
  H --> I[Candidate replay]
  I --> J[Honest verdict and TraceDiff]
```

## Code map

- `packages/core/src/index.ts`: JSON serialization, normalization, failure identities, Session, verdict rules, persistence and TraceDiff. Core has no runtime dependencies.
- `packages/cli/src/index.ts`: argument validation, command output and exit codes.
- `packages/cli/src/runner.ts`: separate process lifecycle, log quota and deadline.
- `packages/cli/src/worker.ts`: imports trusted agent modules and executes one run.
- `examples/repository/`: real local filesystem/Git/shell workflow, with no external API requirement.
- `scripts/package-smoke.mjs`: packs packages and installs them offline into an unrelated project; verifies runtime, CLI and TypeScript declarations.
- `test/`: contract/regression tests for SDK, persistence and CLI.

## Invariants

1. Strict matching is always the default, including CI.
2. Matching includes boundary kind, exact name, invocation order and selected input hash.
3. Full replay never invokes a wrapped live callback.
4. A violation remains recorded even if orchestration catches the error.
5. Baseline evidence must reproduce before judging a candidate.
6. Extra calls, input changes, incomplete evidence and failed workers cannot become fixed.
7. Counterfactuals explore possibilities; they do not certify fixes.
8. Canonical artifacts preserve inputs/outcomes and bind optional snapshot metadata without depending on a database.

CLI runs baseline and candidate in separate processes, with the same immutable source tape sent to each. This removes shared module caches and global variables across runs. It does not isolate the filesystem, network, environment or child-process descendants. SDK verification deliberately remains in-process for embedding.

## Compatibility boundaries

Tape format version 1 and structural normalization v1 are documented contracts. Changes need regression fixtures, migration/compatibility notes and explicit review. Package releases use one shared version and an exact CLI→core dependency. ESM and Node 22/24 are the supported targets; CI exercises Linux, pinned Intel macOS 15 and Windows. macOS is pinned to a supported image so latest-image migrations do not silently change the portability baseline.

Start with a failing regression and a narrow change. Keep formatting consistent with `npm run format`. See CONTRIBUTING.md for the development/review process and ROADMAP.md for scoped work.

## v0.2.0 additions

See the [v0.2.0 upgrade contract](upgrade-0.2.md) for new APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work. v0.2.0 is published; existing v1 tape behavior is preserved.

For v0.3.0 source APIs, read the [disk sessions, journals and integration contract](upgrade-0.3.md).
