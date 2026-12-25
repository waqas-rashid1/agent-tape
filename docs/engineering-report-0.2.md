# Engineering report: v0.2.0 candidate

Prepared 2026-12-25 before publication. This report records source validation, not universal correctness or npm publication. See the [release notes](releases/v0.2.0.md) for publication verification. Main protections remain enabled.

## What changed

1. **Performance and storage** — [core I/O](../packages/core/src/io.ts) provides chunked JSONL iteration, incremental atomic writing, streamed integrity verification and file TraceDiff. Optional sidecars deduplicate large string leaves (including shared system prompts across differing user requests) and whole payloads; archives expand sidecars before native zstd compression. [Core sessions](../packages/core/src/index.ts) avoid aggregate canonical-string copies during validation/snapshotting. Ordered cursor lookup was already O(1), so it is preserved rather than replaced by a reorder-tolerant index.
2. **Verdict accuracy** — [core engine](../packages/core/src/index.ts) provides expected/actual call diagnostics and JSON-pointer drift locations, explicit partial-mode verification, versioned optional request-ID normalization and guards against counterfactual/redacted evidence. Strict matching and legacy structural hashes are unchanged. [Adversarial fixtures](../test/verdicts.vitest.mjs) include 21 candidate traps plus malformed evidence, partial-mode and normalization checks. Zero false fixed results were observed for the declared traps; this is not a proof for arbitrary programs.
3. **Integrity and redaction** — [scrubbing](../packages/core/src/scrub.ts) detects known credential patterns, recursively inspects nested JSON/base64, records a manifest and marks resealed copies as unsuitable for fix certification. [I/O](../packages/core/src/io.ts) verifies exact-byte seals, optional prevHash/root chains, sidecar hashes, record order and decoded-size bounds. Regular-file checks, no-overwrite publication and private file modes are retained. [Storage tests](../test/streaming.vitest.mjs) cover damaged chains, missing/corrupt blobs, path attacks, expansion bounds, legacy bytes, archive round trips and corrupt trailers after an early diff.
4. **TraceDiff UX** — [presentation](../packages/cli/src/presentation.ts) adds safe terminal output, JSON/quiet/Markdown modes and offline HTML with timeline controls, collapsed output, file loading and step links. Optional agent-name metadata is supported; missing names are not invented. Dollar savings are reported as unmeasured. [CLI entry](../packages/cli/src/index.ts) integrates formats and new commands; [worker](../packages/cli/src/worker.ts) retains diagnostics across IPC. The report never posts a PR comment automatically.
5. **Developer experience** — [onboarding](../packages/cli/src/onboarding.ts) supplies non-overwriting init scaffolds and a bounded heuristic doctor scan. [Adapters](../packages/core/src/adapters.ts) provide lossless binary envelopes, explicit platform path normalization, monotonic chunk collection and MCP protocol-error handling. [Runner](../packages/cli/src/runner.ts) carries optional recording metadata into isolated workers. See [CLI tests](../test/cli-upgrade.vitest.mjs) and [security/adapter tests](../test/security-adapters.vitest.mjs).
6. **Quality and documentation** — [Vitest configuration](../vitest.config.mjs), [performance smoke](../test/performance.vitest.mjs), [benchmarks](../benchmarks/README.md), README, getting-started, security, API and release documentation are synchronized. Vitest is development-only. Core still has zero runtime dependencies. The optional proxy scaffold was deferred under the existing gateway non-goal.

## Before and after

Linux x64, Node v22.22.3, three isolated processes per version. Values are medians; [all samples and methodology](benchmarks/comparison-0.1.1-0.2.0.json) are retained. The baseline is the published v0.1.1 release tarball. Numbers are observations for synthetic workloads, not SLAs.

- 1000-event recording: **63.81 ms → 48.67 ms** total; incremental overhead over direct awaited callbacks: **62.89 ms → 47.70 ms**.
- 10000-event replay, including session validation/snapshot construction: **745.32 ms → 480.28 ms**, about **36% lower latency**.
- TraceDiff at the last event of two 5000-event tapes: **337.05 ms → 200.73 ms**, about **40% lower latency**.
- Whole-worker peak RSS across those workloads: **145.82 MiB → 128.26 MiB**. This is not a per-operation incremental heap measurement.
- Default legacy 10000-event tape size remains **2,876,864 bytes**. Compatibility mode does not silently introduce compression or sidecars.

Large-file tests used `--max-old-space-size=128`, 32 KiB repeated payloads and full traversal of both identical tapes for diff:

- [50 MiB target](benchmarks/stream-50mib.json): 52,994,545-byte tape; writing 1.35 s; verification 1.20 s; diff 2.33 s; peak RSS **124.64 MiB**. Sidecars plus JSONL: **780,938 bytes**; standalone zstd: **80,094 bytes**.
- [500 MiB target](benchmarks/stream-500mib.json): 529,957,345-byte tape; writing 11.12 s; verification 9.74 s; diff 21.10 s; peak RSS **145.29 MiB**. Sidecars plus JSONL: **7,526,138 bytes**; standalone zstd: **796,879 bytes**.

The 500 MiB baseline is unsupported by v0.1.1's 64 MiB limit, so no baseline latency is fabricated. Repeated synthetic strings are exceptionally compressible; real-world storage savings will vary. Sub-second replay was demonstrated for the small-payload 10000-event workload, not for 500 MiB artifacts.

## Validation

- 38 legacy node:test tests and 54 Vitest cases, including adversarial verdict fixtures and performance smoke.
- Full `npm run release:check`: build, tests, offline clean-consumer package install and declarations, real filesystem/Git/shell demo, documentation links, formatting and version metadata.
- Explicit `npm run typecheck`, `npm run lint` (TypeScript plus formatting), and build.
- Chrome exercised the generated offline HTML: CSP rendering, slider navigation, local two-file loading, seal rejection and first-divergence navigation.
- 50/500 MiB streaming stress tests passed with a 128 MiB old-space heap and a 300 MiB whole-process RSS budget.
- GitHub's existing CI matrix runs these regressions on Node 22/24 across Linux, macOS and Windows. Its status must be checked on the PR; local Linux results alone are not cross-platform proof.

## Limits and v0.3 recommendations

The [upgrade contract](upgrade-0.2.md) is the authoritative list of boundaries. In particular:

- Parser/writer overhead and file integrity/diff are bounded by the largest record. `readTape`, Session recording/replay and CLI IPC still materialize calls; they do not offer O(1) total-memory replay. Prioritize a disk-backed replay session with immutable authenticated file handles before advertising huge-tape replay.
- Hash chains/seals establish consistency, not trusted origin. Retain trusted capture channels and restricted directories. Sidecars require their directory and can leave orphan blobs after failed publication; add explicit garbage collection only with a safe reference model.
- Redaction cannot recognize every secret or arbitrary encoding. Scrubbed evidence always fails certification. Capture-time allowlists and explicit user redactors are a better next step than broad “secret-free” claims.
- Chunk collection retains timing metadata but is not a streaming scheduler. Concurrency, crash recovery, real filesystem overlays and transport-level streaming require separate semantics/design work.
- Structural v2 is an explicit SDK header opt-in; old tapes retain v1 behavior. Model/user-prompt changes outside that matching contract still need new evidence. Fresh live tests remain necessary for changed repository code.
- The HTML viewer is size-limited and is not a verification oracle. Its local file parser checks seals/basic structure, not every CLI schema rule. Doctor is a heuristic scanner, not enforcement; the generated config is a reference, not an implicit runtime config.
- No proxy, hosted service, database, telemetry or automatic PR posting is added. No release is published or main protection weakened by this work.
