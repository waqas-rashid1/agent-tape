# Reproducible benchmarks

Build the candidate with `npm run build`. Download the published v0.1.1 core tarball from the trusted GitHub release, verify its checksum, and extract it into ignored work/baseline-011. No baseline code is modified.

```sh
node benchmarks/compare.mjs work/baseline-011/package/dist/index.js work/comparison.json
node --max-old-space-size=128 benchmarks/stream.mjs 50
node --max-old-space-size=128 benchmarks/stream.mjs 500
```

Comparison uses three isolated Node processes per version and reports medians plus all samples. Workloads are 1000 sequential recorded calls; 10000 frozen replay calls; 5000-event TraceDiff with divergence at the last event. The clock includes validation/session construction for replay and both tape validations for diff. RSS is the whole worker's high-water mark, not incremental heap. Recording reports both total SDK execution and incremental time relative to 1000 direct awaited callbacks in the same worker. This small subtraction is sensitive to JIT/scheduling noise; all samples are retained. Tape size is the legacy sealed 10000-event tape. Small fixture tests do not establish latency for real model payloads.

Streaming workloads generate repeated 32 KiB payloads and validate entire sealed artifacts under a 128 MiB old-space heap. They measure write, integrity verification, full identical-file diff, sidecar bytes and standalone zstd archive bytes. Memory budget is 300 MiB whole-process RSS, including buffers and Node overhead. This is deliberately highly compressible synthetic data; do not generalize its storage ratio to arbitrary repositories. v0.1.1 cannot load the 500 MiB case due to its 64 MiB file cap, so no fabricated baseline number is reported.

Vitest's performance smoke asserts workload counts, artifact bounds and a generous 15-second hang budget across changed modules. It does not use fragile millisecond thresholds as a universal CI performance SLA. Tests and benchmarks use no network, provider credentials or paid model calls. Benchmark JSON in docs/benchmarks records measurements from the local Linux/Node environment; GitHub CI exercises functional tests on Node 22/24 and Linux/macOS/Windows.

## Current configurable workload and disk sessions

`npm run benchmark:local -- 1000 256` reports capture, seal, parse, replay, tape size and RSS with a configurable call count and payload byte count, bounded to an estimated 50 MiB materialized tape. Frozen replay asserts zero live callbacks.

`npm run benchmark:disk -- 70` (or `500`) measures complete file-backed baseline/candidate verification with a 128 MiB old-space heap and a 300 MiB RSS budget. This includes evidence snapshots; it is not a sub-second latency claim.
