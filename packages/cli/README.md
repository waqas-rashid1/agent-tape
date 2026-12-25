# @agent-tape/cli

Portable coding-agent failure recording and fix verification.

```sh
agenttape record agent.mjs failure.tape.jsonl
agenttape replay failure.tape.jsonl agent.mjs
agenttape verify failure.tape.jsonl baseline.mjs candidate.mjs
agenttape diff before.tape.jsonl after.tape.jsonl
```

Agent modules export `async function run(session)` and wrap their I/O using `@agent-tape/core`. Baseline and candidate run in separate child processes. Strict matching is the default. Runs have a 60-second timeout; customize with `--timeout-ms` (1–3600000). Agent logs go to stderr; command results are JSON on stdout, except interactive terminal diffs or explicitly selected text/Markdown output.

Exit status 0 means a successful operation or verified fix; 1 means reproduced/different failure or trace difference; 2 means unverifiable evidence, unsupported operation or invalid usage. Recording an expected failure saves a tape before returning 1. `export-eval` is a documented stub and exits 2.

See [getting started](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/getting-started.md), [CI integration](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/ci.md), and [security](https://github.com/waqas-rashid1/agent-tape/blob/main/SECURITY.md).

Node.js 22+. Apache-2.0.

v0.2.0 includes integrity-only `verify TAPE`, `--match`, partial verification, `diff --html/--json/--quiet/--format github-md`, `scrub`, `archive`, `restore`, `init` and `doctor`. Read the [upgrade contract](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/upgrade-0.2.md) for limits. v0.2.0 is published on npm.

The v0.3.0 source adds `--disk`, `recover`, and executable `agenttape.config.json` support. See the [v0.3 contract](https://github.com/waqas-rashid1/agent-tape/blob/main/docs/upgrade-0.3.md).
