<div align="center">

# AgentTape

**Record the failure. Replay the run. Verify the fix.**

Fix verification for coding agents — a deterministic flight recorder.

[![CI](https://github.com/waqas-rashid1/agent-tape/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/waqas-rashid1/agent-tape/actions/workflows/ci.yml)
[![Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-22%20%7C%2024-417e38)](docs/getting-started.md)

[Get started](docs/getting-started.md) · [API](docs/api.md) · [CI integration](docs/ci.md) · [Contribute](CONTRIBUTING.md) · [Roadmap](ROADMAP.md)

</div>

AgentTape records a coding-agent run into a portable, sealed `.tape.jsonl` file. It re-executes your orchestration with frozen model and tool I/O, shows the first divergence between recordings, and reports whether a fix is supported by the recorded evidence.

> Keep Langfuse for traces. Keep Inngest if you need durable execution.
> Add AgentTape when you need to replay a coding failure exactly and prove the fix in CI.

**Status:** pre-1.0, with a deliberately bounded contract: sequential, awaited JSON I/O on Node.js 22/24. [Version 0.2.0](https://github.com/waqas-rashid1/agent-tape/releases/tag/v0.2.0) is published on GitHub and npm, with fresh registry installation and replay checks verified. Review the [limits](#limits-you-should-know) before adopting.

New commands below require **v0.2.0** or a source build; npm v0.1.1 does not include them. See the [v0.2.0 release notes](docs/releases/v0.2.0.md) and [upgrade contract and limits](docs/upgrade-0.2.md).

## Try it in three steps

```sh
git clone https://github.com/waqas-rashid1/agent-tape.git && cd agent-tape
npm ci
npm run demo
```

No API keys, database or paid model calls are needed. The demo records a parser failure, replays the baseline, and verifies its fix:

```json
{
  "verdict": "fixed",
  "message": "Original failure gone; all calls matched within tape bounds"
}
```

For an actual temporary repository with filesystem writes, Git and shell tests:

```sh
npm run demo:workflow
```

This workflow fixes an orchestrator that incorrectly parses TAP test output as JSON. It demonstrates real capture and frozen replay; it does not claim that frozen output retests changed repository code. [Walk through it](docs/getting-started.md).

## From failure to evidence

```mermaid
flowchart LR
  A[Record a failing agent run] --> B[Sealed local tape]
  B --> C[Reproduce baseline]
  C --> D[Replay candidate fix]
  D --> E[Honest CI verdict]
  B --> F[TraceDiff: first divergence]
```

- **I/O fidelity:** named boundaries for models, tools, MCP, shell, filesystem and Git.
- **Portable evidence:** local JSONL, failure fingerprints and an integrity seal.
- **TraceDiff:** the first changed request, outcome or result.
- **Honest verification:** unrecorded work cannot become a green fix verdict.
- **Your orchestration:** wrap existing ports; keep your agent runtime and SDKs.

## Use the CLI

After building, these commands use your local CLI:

```sh
# Expected exit 1: the failure is saved as evidence.
npx --no-install agenttape record examples/agent.mjs failure.tape.jsonl
# Expected exit 1: the recorded failure reproduces.
npx --no-install agenttape replay failure.tape.jsonl examples/agent.mjs
# Expected exit 0: the parser fix stays within the recording.
npx --no-install agenttape verify failure.tape.jsonl examples/agent.mjs examples/fixed.mjs
# Compare any two recordings; exit 1 if they differ.
npx --no-install agenttape diff before.tape.jsonl after.tape.jsonl
```

Run the commands separately when your shell stops on nonzero exit codes. Tapes are never overwritten. CLI results are JSON on stdout; agent logs go to stderr. Each orchestration runs in a fresh child process with a configurable deadline. [CLI behavior and troubleshooting](docs/troubleshooting.md).

## Included in v0.2.0

```sh
# Scaffold a fake-model demo, test snippet and CI workflow in an empty directory.
npx --no-install agenttape init my-agent-demo
npx --no-install agenttape doctor my-agent-demo
# Integrity validation only; this does not claim the agent is fixed.
npx --no-install agenttape verify failure.tape.jsonl
# Offline first-divergence report; use --json or --quiet for text workflows.
npx --no-install agenttape diff before.tape.jsonl after.tape.jsonl --html report.html
# Share a separate redacted copy; retain the original private evidence.
npx --no-install agenttape scrub failure.tape.jsonl sharing.tape.jsonl
```

Use `--match structural` explicitly for relaxed matching. Prompt experiments use live model results with `verify TAPE BASELINE CANDIDATE --mode partial --match structural`; partial mode still enforces recorded tool inputs. `record ... --chain --deduplicate` enables per-record integrity and optional payload sidecars. [All commands, security boundaries and compatibility details](docs/upgrade-0.2.md).

## Next source version: v0.3.0

The source branch adds `--disk` recording/replay/verification, durable journals and inspection recovery, runnable configuration, pull-based streaming, explicit parallel groups, provider adapters and a virtual filesystem. These APIs require a source build until v0.3.0 is released. See the [v0.3 contract and examples](docs/upgrade-0.3.md). Published v0.2.0 remains available through npm.

## Locate the first divergence

TraceDiff stops at the first changed boundary and includes its exact name, step, field and both values. For example, a changed tool result is reported as:

```json
{
  "firstDivergence": {
    "step": 0,
    "field": "outcome",
    "callName": "tests.run",
    "kind": "shell",
    "left": { "ok": true, "value": { "exitCode": 1 } },
    "right": { "ok": true, "value": { "exitCode": 0 } }
  }
}
```

This shows where two captures differ. Use baseline-first verification to determine whether the recorded evidence supports a fix.

## Wrap existing I/O

```ts
import { record, verify, type Session } from '@agent-tape/core';

async function baseline(session: Session) {
  const model = session.wrapLlm('model.answer', async () => '{"answer":42}');
  const response = await model({ prompt: 'Return an answer as JSON' });
  JSON.parse(response).answer.toUpperCase(); // Original orchestration bug.
}

async function candidate(session: Session) {
  const model = session.wrapLlm('model.answer', async () => {
    throw new Error('Full replay must not call the model');
  });
  const response = await model({ prompt: 'Return an answer as JSON' });
  String(JSON.parse(response).answer).toUpperCase();
}

console.log(await verify(await record(baseline), baseline, candidate));
```

Use `wrapLlm`, `wrapTool`, `wrapMcp`, `wrapShell`, `wrapFs` and `wrapGit` with your own implementations. Include all relevant configuration in JSON inputs: prompts, model options, cwd, arguments, paths and tool identity. v0.2.0 supplies generic wrappers. v0.3.0 adds optional SDK-shaped adapters without provider dependencies. [API reference](docs/api.md) · [integration contract](docs/integration.md) · [architecture](docs/architecture.md).

## Replay modes and matching

| Mode             | Model                   | Tools                    | Purpose                                                                                 |
| ---------------- | ----------------------- | ------------------------ | --------------------------------------------------------------------------------------- |
| `full`           | Frozen                  | Frozen                   | Default debug/CI; ~$0 API; verify orchestration, parsers, harness, retries and wrappers |
| `partial`        | Live                    | Frozen                   | Model/prompt experiments in the recorded tool world; model calls cost money             |
| `live`           | Live                    | Live                     | Capture only, through `record`                                                          |
| `counterfactual` | Frozen + step overrides | Frozen + outcome patches | Explore alternative results; not fix evidence                                           |

| Profile      | Request matching                                        | Default                  |
| ------------ | ------------------------------------------------------- | ------------------------ |
| `strict`     | Exact `inputHash`, kind, name and order                 | **Always, including CI** |
| `structural` | Kind/name and normalized input through `structuralHash` | Explicit opt-in only     |

Structural normalization v1 recursively removes `timestamp`, `createdAt` and `updatedAt`. For LLM inputs it additionally removes `system`/`systemPrompt` keys and array messages with `role: "system"`. Paths, other text, arguments and user messages remain exact. This relaxation may hide meaningful changes. Partial replay still requires requests to match; changed user prompts and newly requested tools can leave the recording.

## What the verdict means

| Verdict            | Evidence                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `still_failing`    | The same failure signature reproduces                                                                                              |
| `fixed`            | The original failure is gone, every recorded call is consumed, and the run stays inside tape bounds                                |
| `diverged`         | A different failure occurs, or the candidate stops before consuming the recorded path                                              |
| `cannot_judge`     | An unrecorded call/input, invalid boundary execution, or incomplete candidate run; unrecorded requests include the exact call name |
| `cannot_reproduce` | Baseline evidence is invalid, has no failure, or cannot replay its failure and call sequence                                       |

**Never emit `fixed` if the run left the recording.** Verification first reproduces the baseline. Catching a boundary error does not erase its violation. Signatures use error class + failing span + route suffix + optional assertion ID; messages and stack traces are excluded.

A fix verdict describes behavior under frozen I/O. To prove changed repository code passes tests, run those tests live as separate CI evidence. [Cross-branch verification](docs/integration.md#cross-branch-verification).

CLI exit codes are **0** for a successful operation/fix, **1** for failure/difference, and **2** for unverifiable evidence, unsupported operations or invalid usage. `export-eval` intentionally exits 2 and points to its [future bridge specification](docs/export-eval.md).

## Add it to your workflow

AgentTape is a local library/CLI. Install it in your application or CI runner; there is no server to deploy. Install the published packages in your Node.js 22/24 project:

```sh
npm install --save-exact @agent-tape/core@0.2.0 @agent-tape/cli@0.2.0
npx agenttape --version
```

Commit your lockfile for CI. Source installation and matching GitHub Release tarballs are also supported.

- [Installation and release tarballs](docs/getting-started.md#install-a-release-without-the-monorepo)
- [Tested GitHub Actions recipe and artifact handling](docs/ci.md)
- [Baseline/candidate build separation](docs/integration.md#cross-branch-verification)
- [Release process and npm setup](docs/releasing.md)

## How it fits

| Tool/category               | Primary job                                 | AgentTape relationship                          |
| --------------------------- | ------------------------------------------- | ----------------------------------------------- |
| Langfuse / LangSmith        | Traces and observation                      | Keep them; add portable replay and verification |
| Inngest / workflow runtimes | Durable execution                           | Wrap I/O without replacing the runtime          |
| E2B / Daytona / Modal       | Isolated environments                       | Bind optional snapshot IDs; no provisioning     |
| AgentTape                   | Failure replay, TraceDiff, fix verification | TypeScript-first; local JSONL; no database      |

Built for TypeScript/Node coding agents that edit repositories, run tests and call tools. Single-shot chatbots with no tools are a weak fit.

## Limits you should know

- All nondeterministic I/O must be wrapped. Imports and unwrapped code execute with your permissions; this is not a sandbox.
- Calls must be sequential and awaited. Nested/concurrent calls and unfinished calls fail closed; callers remain responsible for awaiting completed promises.
- Boundaries accept lossless JSON. Encode binary, collect streams, and return shell stdout/stderr/exit status explicitly. Live capture preserves original exceptions; replay restores supported built-in errors and enumerable JSON error fields such as code. Custom prototypes, stacks and cause chains are not restored.
- Frozen writes do not modify your filesystem. Subsequent reads must also be wrapped.
- Recording buffers a completed run in memory. There is no crash-recovery journal. Materialized reader limit: 64 MiB by default; streaming integrity/diff limit: 512 MiB, 64 MiB per record; call limit: 100000; JSON nesting limit: 100. Session replay still retains the tape in memory.
- File publication is atomic and exclusive and requires a filesystem with hard-link support. POSIX tapes are created with mode 0600.
- CLI runs have a 60-second deadline and 1 MiB log quota. Child-process descendants need runner/container limits. SDK verification is in-process and has no built-in timeout.
- SHA-256 seals detect changes; they do not establish authenticity. Snapshot IDs are metadata, not restored environments.
- Tapes can contain secrets and proprietary code. Read [SECURITY.md](SECURITY.md) before storing or sharing them.

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md), then the [architecture map](docs/architecture.md), [roadmap](ROADMAP.md) and [starter issues](https://github.com/waqas-rashid1/agent-tape/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22).

```sh
npm ci
npm run check
npm run format:check
```

Every PR must strengthen I/O fidelity, portable sealed artifacts, TraceDiff, honest verdicts, runtime independence or TypeScript/local-first operation. Questions belong in [Discussions](https://github.com/waqas-rashid1/agent-tape/discussions); bugs belong in [Issues](https://github.com/waqas-rashid1/agent-tape/issues).

For the first 90 days, we are not building observability dashboards, a durable runtime, sandbox cloud, an LLM gateway, codebase memory/GraphRAG, a full Spec2Eval product, a PM/ticket system, or UI polish ahead of replay fidelity. `export-eval` remains a bridge spec and stub only.

[Changelog](CHANGELOG.md) · [Support](SUPPORT.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Apache-2.0](LICENSE)
