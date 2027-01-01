# Troubleshooting

## Recording exits 1

Expected when the recorded orchestration fails. A successful capture prints the path, call count and failure signature. Confirm the tape exists before proceeding. Capture infrastructure failures exit 2 and do not produce trustworthy evidence.

## Unrecorded call or input / cannot_judge

Read `callName` and the message. Check kind/name, invocation order and complete inputs. Changed paths, cwd, environment, prompts or arguments can intentionally leave strict recording bounds. TraceDiff two captures to locate the first change. Do not select structural matching merely to make CI green.

## cannot_reproduce

Check that the tape is complete and sealed, then replay the exact baseline module and its dependencies. A baseline with no failure cannot prove a fix. Worker import errors, process exits, deadlines, changed baseline control flow and missing recorded calls invalidate baseline evidence.

## diverged

A different failure occurred, or the candidate stopped before consuming the tape. Preserve this diagnostic and investigate the control-flow difference. An early successful return can mean the candidate skipped relevant work.

## A live test fails although frozen verification says fixed

Frozen I/O proves behavior under recorded outcomes. It does not execute changed test commands or evaluate modified repository contents. Run current tests in a separate live CI step and capture fresh evidence when the external world changes.

## EEXIST when writing a tape

AgentTape never overwrites an existing tape, including a symlink at that path. Pick a new artifact path or deliberately archive/remove the old recording. Atomic publication uses a hard link on the destination filesystem; unsupported network/virtual filesystems can reject this operation. Use a normal local workspace volume, then upload the completed artifact.

## Large tape, invalid JSON or encoding

Both packages are published as v0.4.0. The default materialized reader refuses tapes above 64 MiB. File-backed APIs and the opt-in CLI `--file-backed` flag for `record`/`verify` allow 512 MiB decoded evidence by default, 64 MiB per record, 100000 calls and JSON depth 100. Use valid UTF-8. Encode binary as base64 and return null for void. Never use Date, Buffer, sparse arrays, cycles, getters or hidden properties as boundary values. Use published `streamLlm`/`streamBytes` for explicit pull boundaries; hidden transport framing is not intercepted. `streamBytes` expects Uint8Array chunks, not strings. Bound provider/tool output before returning it.

## Timeout or unexpectedly terminated worker

Use `--timeout-ms` for a different per-run deadline. A candidate that times out is cannot_judge; a baseline that cannot complete is cannot_reproduce. Logs are limited to 1 MiB per worker. Worker stdout/stderr go to CLI stderr, keeping JSON stdout usable. An agent that calls process.exit before returning provides no result. The CLI terminates its worker, not a whole process tree; configure a CI job timeout or container limit for descendants.

## Cannot install from npm

Both matching packages are published as v0.4.0; check network access and registry configuration. New source flags described as unreleased are not in that tarball. Use a source checkout or both matching release tarballs. Do not mix CLI/core versions. `npx --no-install agenttape` uses the local installation and avoids fetching an unrelated package named agenttape.

## Help and private data

Use Discussions for questions and the bug form for minimal synthetic reproductions. Include OS, Node version, package version, command, profile and exact verdict. Send security details through private vulnerability reporting. Never attach credentials or private tapes publicly.

## v0.2.0 additions

See the [storage and inspection compatibility guide](upgrade-0.2.md) for APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work.

## Leftover journal blocks retry

In-memory `record()` has no journal. SDK `recordFile()` uses exclusive creation of `PATH.journal`; a crash or failed final publication can leave it behind. Do not overwrite or silently delete it. The v0.4.0 error names the exact journal and an inspection recovery command:

```sh
# Choose a new output path.
npx --no-install agenttape recover failure.tape.jsonl.journal inspection.tape.jsonl
```

The SDK equivalent is:

```js
import { recoverJournal } from '@agent-tape/core';
await recoverJournal('failure.tape.jsonl.journal', 'inspection.tape.jsonl');
```

The recovered header has `incomplete: true` and verification refuses it. The journal is preserved. Keep it for diagnosis and record to a new path, or deliberately move it aside after inspection before retrying the old path. Recovery never resumes effects. See [file-backed recovery](file-replay.md).
