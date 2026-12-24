# AgentTape

**Fix verification for coding agents — a deterministic flight recorder.**

Record a coding-agent failure once in a portable, sealed `.tape.jsonl` artifact. Re-execute your orchestration with frozen I/O, inspect the first divergence with TraceDiff, and get an honest CI verdict for a candidate fix.

> Keep Langfuse for traces. Keep Inngest if you need durable execution.
> Add AgentTape when you need to replay a coding failure exactly and prove the fix in CI.

## Three-command quickstart

Requires Node.js 22+ and npm, from a clone of this repository. Packages are not yet published.

```sh
npm ci
npm run build
npm run demo
```

The demo records a JSON-parser failure and verifies a corrected parser with **zero model requests**, printing `fixed`. It uses a local fake model; no credentials are required.

```sh
# Capture intentionally exits 1 because the example fails; the tape is still saved.
npx agenttape record examples/agent.mjs example.tape.jsonl
npx agenttape replay example.tape.jsonl examples/agent.mjs
npx agenttape verify example.tape.jsonl examples/agent.mjs examples/fixed.mjs
npx agenttape diff first.tape.jsonl second.tape.jsonl
```

## Integrate at your I/O boundaries

```ts
import { record, writeTape, type Session } from '@agenttape/core';

async function run(session: Session) {
  const tests = session.wrapShell('shell.tests', async (input: { cwd: string }) => {
    // Call your existing shell adapter and return JSON:
    return { stdout: 'passed', stderr: '', exitCode: 0, cwd: input.cwd };
  });
  const result = await tests({ cwd: '/repo' });
  if (result.exitCode !== 0) throw new Error('Tests failed');
}
await writeTape('run.tape.jsonl', await record(run));
```

Wrap your own ports with `wrapLlm`, `wrapTool`, `wrapMcp`, `wrapShell`, `wrapFs`, and `wrapGit`. AgentTape does not own your agent loop or require an orchestration framework. Custom orchestrators, OpenAI/Anthropic SDK calls, and MCP clients can sit behind these wrappers. There are no provider-specific adapters yet. See [integration and fidelity contract](docs/integration.md).

## Replay matrix

| Mode | Model | Tools | Purpose |
| --- | --- | --- | --- |
| `full` | Frozen | Frozen | Default debug and CI; ~$0 API; verify orchestration, parsers, harness, retries and wrappers |
| `partial` | Live | Frozen | Test prompt/model upgrades against the recorded tool world; model calls cost money |
| `live` | Live | Live | Capture only, through `record` |
| `counterfactual` | Frozen + step overrides | Frozen + patches | Explore changed boundary outcomes; never evidence of a verified fix |

| Match profile | Behavior | Default |
| --- | --- | --- |
| `strict` | Exact `inputHash`, plus exact kind/name and invocation order | **Always, including CI** |
| `structural` | `structuralHash` over kind/name and normalized input; ignores documented timestamps and system-prompt prose | Explicit opt-in only |

Structural v1 recursively removes keys named `timestamp`, `createdAt`, and `updatedAt`. For LLM inputs only, it also removes `system`/`systemPrompt` keys and array messages with `role: "system"`. Other strings, paths, argument order and user messages remain exact. This can hide semantically meaningful changes; use strict CI unless you deliberately accept that equivalence. Partial mode still matches requests: changed user prompts or new tool calls leave tape bounds. A system-prompt upgrade can use explicitly selected structural matching.

## Honest verdicts

| Verdict | Meaning |
| --- | --- |
| `still_failing` | Same failure signature reproduces |
| `fixed` | Original failure gone **and** all calls stayed inside tape bounds |
| `diverged` | Different failure, or candidate stops before consuming the recorded path |
| `cannot_judge` | Unrecorded call/input or unsupported boundary execution; includes the exact call name |
| `cannot_reproduce` | Baseline tape fails integrity/schema validation or baseline orchestration cannot reproduce its recorded failure and call sequence |

Verification first replays the baseline, then the candidate, both with full frozen I/O. An artifact with no baseline failure cannot prove a fix. Skipped recorded calls are conservatively `diverged`. Extra, reordered, renamed, or input-mismatched calls are unrecorded requests and yield `cannot_judge`. Catching a boundary error does not erase that violation. Failure signatures use error class + failing span name + route suffix + optional assertion ID; messages and stack traces are excluded.

**Never emit `fixed` if the run left the recording.** A `fixed` verdict proves only the replayed orchestration behavior. Frozen test output cannot prove that changed repository code now passes real tests. Capture fresh live test evidence separately. See [cross-branch verification](docs/integration.md#cross-branch-verification).

CLI exit codes: `0` for `fixed`/successful command, `1` for failures or differences, `2` for `cannot_judge`, `cannot_reproduce`, unsupported operations or usage errors. `record` saves a failing tape before exiting 1. `replay` reports run details; only `verify` issues a fix verdict.

## How it fits

| Tool/category | Primary job | AgentTape relationship |
| --- | --- | --- |
| Langfuse / LangSmith | Observe and inspect traces | Keep them; add portable replay and verification |
| Inngest / workflow runtimes | Durable execution | Keep them; wrap their I/O boundaries |
| E2B / Daytona / Modal | Run isolated environments | Optional snapshot ID binding only; no provisioning |
| AgentTape | Frozen boundary replay, TraceDiff, honest fix verdict | TypeScript-first, local JSONL, no database required |

The beachhead is TypeScript/Node coding agents that edit repositories, run shell/tests and call MCP tools. Single-shot chatbots without tools are a weak fit.

## Scope and limitations

This initial implementation supports **sequential, awaited JSON I/O boundaries**. All nondeterministic I/O must be wrapped. Concurrent, nested, or unawaited boundaries fail closed. Encode binary values as base64, use `null` for void, collect streams before returning, and return shell exit status/stdout/stderr explicitly. Frozen filesystem writes do not modify the real filesystem: every subsequent read must also use a wrapper. Imported modules and unwrapped code remain executable and are not sandboxed. Custom error prototypes are not preserved; errors replay with their recorded name/message and failure identity. See [tape format](docs/tape-format.md).

Seals are SHA-256 integrity checks, **not signatures or provenance proof**. Anyone able to rewrite a tape can reseal it. Tapes can contain source code, prompts, secrets and command output; review [SECURITY.md](SECURITY.md) before sharing them. Snapshot IDs are metadata only, not automatic restores.

Hard non-goals for the first 90 days:

- Observability dashboards or a LangSmith/Langfuse clone
- Durable workflow runtime or an Inngest clone
- Sandbox cloud; bind optional snapshot IDs only
- LLM gateway or failover proxy
- Codebase memory or GraphRAG MCP server
- Full Spec2Eval product; only [bridge spec](docs/export-eval.md) and `export-eval` CLI stub
- PM or Linear ticket product
- UI polish before replay fidelity

Every PR must strengthen coding-agent I/O fidelity, portable sealed artifacts, TraceDiff-first UX, honest cross-branch verdicts, runtime independence, or TypeScript/local-first operation. Otherwise defer it.

## Development

`npm test` builds and runs SDK and CLI tests. `npm run typecheck` checks the TypeScript packages. GitHub Actions runs on Node 22 and 24. See [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), and [SUPPORT.md](SUPPORT.md). Licensed under [Apache-2.0](LICENSE).
