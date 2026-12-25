# @agent-tape/core

Deterministic fix verification for TypeScript coding agents. Record JSON I/O boundaries, replay frozen model/tool results, and obtain an honest fix verdict.

See the [project guide](https://github.com/waqas-rashid1/agent-tape#readme), [API reference](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/api.md), and [integration contract](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/integration.md).

```js
import { record, verify } from '@agent-tape/core';
const baseline = async (session) => {
  const read = session.wrapTool('read', () => '{"value":42}');
  JSON.parse(await read(null)).value.toUpperCase();
};
const candidate = async (session) => {
  const read = session.wrapTool('read', () => {
    throw new Error('must stay frozen');
  });
  String(JSON.parse(await read(null)).value).toUpperCase();
};
console.log(await verify(await record(baseline), baseline, candidate));
```

Strict matching is the default. Wrap all nondeterministic I/O. Only sequential awaited JSON calls are supported. `verify()` uses the current process; use the CLI for separate baseline/candidate processes. Frozen test outputs are not fresh evidence that changed repository code passes tests.

Node.js 22+. ESM and TypeScript declarations. Apache-2.0. No runtime dependencies.

v0.2.0 includes streaming `iterateTape`, `writeTapeRecords`, `verifyTapeFile` and `traceDiffFiles`, optional payload sidecars/hash chains/zstd archives, redaction manifests and explicit binary/path/MCP/collected-stream helpers. Materialized `readTape` and Session replay still retain calls in memory. Old v1 tapes remain supported; strict matching stays the default. See the [upgrade contract](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/upgrade-0.2.md).

The v0.3.0 source adds FileSession/recordFile/verifyFile, recovery, streamLlm, parallelCalls, FileOverlay and provider-shaped adapters. See the [v0.3 contract](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/upgrade-0.3.md).
