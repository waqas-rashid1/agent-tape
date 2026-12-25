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

Files are limited to 64 MiB, 100000 calls and JSON depth 100. Use valid UTF-8. Encode binary as base64 and return null for void. Never use Date, Buffer, sparse arrays, cycles, getters or hidden properties as boundary values. Collect streams explicitly; native streaming is outside current scope. Bound provider/tool output before returning it.

## Timeout or unexpectedly terminated worker

Use `--timeout-ms` for a different per-run deadline. A candidate that times out is cannot_judge; a baseline that cannot complete is cannot_reproduce. Logs are limited to 1 MiB per worker. Worker stdout/stderr go to CLI stderr, keeping JSON stdout usable. An agent that calls process.exit before returning provides no result. The CLI terminates its worker, not a whole process tree; configure a CI job timeout or container limit for descendants.

## Cannot install from npm

Check the release notes: registry publication may not be available yet. Use a source checkout or both matching release tarballs. Do not mix CLI/core versions. `npx --no-install agenttape` uses the local installation and avoids fetching an unrelated package named agenttape.

## Help and private data

Use Discussions for questions and the bug form for minimal synthetic reproductions. Include OS, Node version, package version, command, profile and exact verdict. Send security details through private vulnerability reporting. Never attach credentials or private tapes publicly.

## v0.2.0 additions

See the [v0.2.0 upgrade contract](upgrade-0.2.md) for new APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work. v0.2.0 is published; existing v1 tape behavior is preserved.

For v0.3.0 source APIs, read the [disk sessions, journals and integration contract](upgrade-0.3.md).
