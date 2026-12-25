# v0.3 readiness-gap implementation

Prepared 2026-12-26. These are source changes in PR #16; npm v0.2.0 remains the published release. The [API contract](upgrade-0.3.md) documents the exact boundaries.

## Delivered

- Package tooling accepts npm 10/11 arrays and npm 12 keyed workspace results, with strict package/path validation. CI exercises package packing and clean installation on all three npm versions.
- TraceDiff preserves the recorded agent name and preceding route for result-only and missing-call differences.
- Public install examples identify v0.2.0. docs/versions.json distinguishes published and source versions; documentation checks reject stale install pins and contradictory release status in current onboarding guidance.
- FileSession, recordFile and verifyFile provide bounded-memory sequential capture/replay. CLI workers exchange paths and summaries. Inputs are cloned before asynchronous disk access. Complete tape validation precedes replay callbacks.
- Completed calls are durably journaled. Recovery preserves complete records and marks the output incomplete; both verification engines refuse certification. Actual worker-timeout tests exercise recovery and temporary-directory cleanup.
- Pull-based streams preserve chunk order, EOF, cancellation and timing metadata. Explicit parallel groups preserve ordered inputs/results and wait for all workers. Virtual filesystem ports apply matched writes without touching the host filesystem.
- Dependency-free provider-shaped adapters, runnable CLI configuration and integration examples demonstrate zero live callbacks in full replay.
- PR #13's MCP example is integrated with original author attribution and its changelog conflict resolved. Golden caught-error/retry/tagged-failure fixtures cover stable serialization, failure identity and exact unknown-call names. Issues #3–#5 are linked for closure on merge.
- Dependabot security updates and automatic merged-branch deletion are enabled. A pinned CodeQL workflow is added. Main still requires independent approval and passing checks, including for admins.

## Validation and measurements

The local full release gate passed **112 tests** (39 node:test and 73 Vitest), build, clean-consumer package installation, TypeScript declarations, real filesystem/Git/shell workflow, documentation links, formatting and version metadata. Additional installed-package declaration checks cover the new public APIs. The previously failing npm 12 package test now passes on Node 24. The integration example captured five live operations and replayed with zero live operations. GitHub check results on PR #16 are the source of cross-platform validation status.

[Final 500 MiB measurement](benchmarks/disk-replay-500mib-0.3.json): 528,618,130 bytes, 16000 calls, complete baseline-plus-candidate verification in **107.81 seconds**, **98.34 MiB peak RSS**, zero live callbacks, under a 128 MiB old-space heap and 300 MiB RSS budget. This includes preflight snapshots and validation. It demonstrates memory scalability, not sub-second latency for huge artifacts. The workload uses repeated 32 KiB synthetic outcomes on Linux/Node 22.22.3; user-retained values and slower filesystems can materially change resource use.

[Configurable local workload](benchmarks/local-0.3.json): 1000 calls with 256-byte values; capture 52.02 ms, seal 60.56 ms, parse 37.60 ms, replay 75.21 ms; 533,974-byte tape; whole-process peak RSS 71.43 MiB. These are single-run observations, not medians or service-level guarantees. Reproduce with the commands in [benchmarks](../benchmarks/README.md).

## Deliberate limits

Parallel task groups do not permit arbitrary concurrent/nested wrapper calls. The virtual filesystem does not intercept native filesystem APIs or shell processes. Streaming preserves application chunks, not sockets or HTTP framing. Journal recovery never repeats unknown external effects. Legacy in-memory Session APIs remain available and retain their memory costs. File-backed operations require additional temporary disk space and per-call fsync during capture. A frozen LLM group counts as one recorded boundary; provider call counts and dollar savings are not inferred. Separate live application tests remain necessary, and no test suite establishes universal correctness.

The implementation adds no hosted service, database, proxy/gateway, automatic sandbox or full eval product.
