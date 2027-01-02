# Reproducible benchmarks

## Local capture and replay

```sh
npm run benchmark:local -- --calls=1000 --payload-bytes=128 --max-bytes=67108864
```

No baseline download or network is required. The deterministic workload reports Node/OS, call and payload counts, sealed artifact bytes, wall time and process memory snapshots for capture, seal, parse and full replay. It asserts zero live callbacks during replay. Limits are 100000 calls, 64 KiB per payload and 64 MiB per artifact; a conservative envelope budget rejects oversized workloads before allocation.

Memory snapshots are bytes for the whole process, not per-stage peaks or incremental allocation. Earlier objects remain retained. Run fresh processes and retain all samples when comparing results; timing varies with hardware, GC and JIT. Repeated synthetic payloads do not represent arbitrary model responses. CI checks correctness and limits, not latency thresholds.

## Historical comparison and large-file storage

Build the candidate with `npm run build`. Download the published v0.1.1 core tarball from the trusted GitHub release, verify its checksum, and extract it into ignored work/baseline-011. No baseline code is modified.

```sh
node benchmarks/compare.mjs work/baseline-011/package/dist/index.js work/comparison.json
node --max-old-space-size=128 benchmarks/stream.mjs 50
node --max-old-space-size=128 benchmarks/stream.mjs 500
```

Comparison uses three isolated Node processes per version and reports medians plus all samples. Workloads are 1000 sequential recorded calls; 10000 frozen replay calls; 5000-event TraceDiff with divergence at the last event. The clock includes validation/session construction for replay and both tape validations for diff. RSS is the whole worker's high-water mark, not incremental heap. Recording reports both total SDK execution and incremental time relative to 1000 direct awaited callbacks in the same worker. This small subtraction is sensitive to JIT/scheduling noise; all samples are retained. Tape size is the legacy sealed 10000-event tape. Small fixture tests do not establish latency for real model payloads.

Streaming workloads generate repeated 32 KiB payloads and validate entire sealed artifacts under a 128 MiB old-space heap. They measure write, integrity verification, full identical-file diff, sidecar bytes and standalone zstd archive bytes. Memory budget is 300 MiB whole-process RSS, including buffers and Node overhead. This is deliberately highly compressible synthetic data; do not generalize its storage ratio to arbitrary repositories. v0.1.1 cannot load the 500 MiB case due to its 64 MiB file cap, so no fabricated baseline number is reported.

## File-backed replay

Build the candidate with `npm run build`, then run the bounded-heap benchmark:

```sh
node --max-old-space-size=128 benchmarks/file-session.mjs 70
```

Pass `--help` to print usage without allocating a workload or creating a temporary directory. The size defaults to 70 MiB and accepts integers from 1 to 500 MiB.

The benchmark runs full baseline and candidate verification over synthetic 32 KiB outcomes and asserts zero live callbacks. Reported RSS is the whole-process peak, including Node overhead and file buffers, not incremental heap. The 300 MiB RSS assertion is a local stress check, not a universal CI threshold. Synthetic repeated payloads do not represent arbitrary model responses. See [file-backed replay](../docs/file-replay.md) and the [70 MiB local sample](../docs/benchmarks/file-replay-70mib.json).

Vitest's performance smoke asserts workload counts, artifact bounds and a generous 15-second hang budget across changed modules. It does not use fragile millisecond thresholds as a universal CI performance SLA. Tests and benchmarks use no network, provider credentials or paid model calls. Benchmark JSON in docs/benchmarks records measurements from the local Linux/Node environment; GitHub CI exercises functional tests on Node 22/24 and Linux/macOS/Windows.
