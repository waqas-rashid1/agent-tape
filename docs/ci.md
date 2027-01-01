# CI integration

AgentTape executes locally inside a Node CI job. There is no hosted AgentTape service to deploy. Both packages are published as v0.4.0. Use a source checkout or matching release packages; freeze dependency versions with a lockfile.

## Runnable example in this repository

[The example workflow](../.github/workflows/agenttape-example.yml) runs on pull requests and manual dispatch. It builds AgentTape, captures an expected failure from the real repository example, verifies the candidate, and retains only synthetic evidence for seven days.

The expected baseline failure is handled by scripts/ci-record.mjs, which accepts exactly exit 1 with a recorded failure. It does not use continue-on-error to hide unrelated infrastructure failures. Verification runs as a normal required-to-succeed step. Unknown calls, invalid evidence and still-failing candidates fail the command.

```sh
npm ci --ignore-scripts
npm run build
node scripts/ci-record.mjs
node packages/cli/bin/agenttape.js verify artifacts/failure.tape.jsonl examples/repository/baseline.mjs examples/repository/candidate.mjs
```

The artifact path is intentionally synthetic and safe for a public demonstration. This is not permission to upload arbitrary user tapes.

## Adapt to your agent

1. Install and lock both packages in your own repository, and build your baseline and candidate independently. Each exports run(session). Keep their dependencies available. Do not overwrite baseline output with candidate output.
2. Capture a baseline tape in a trusted job with live wrapped ports, or download known trusted evidence. Pin the evidence reference; do not accept arbitrary tapes as trusted proof.
3. Run agenttape verify TAPE BASELINE_MODULE CANDIDATE_MODULE --profile strict. The default is strict even when the flag is omitted.
4. Preserve the JSON result and exact failing call for diagnosis. Run fresh repository tests separately so frozen output is not mistaken for fresh code validation.
5. Configure a finite job timeout, restricted permissions and appropriate secret access. Agent modules execute as trusted code, and forked PRs should not receive live credentials.

CLI baselines/candidates run in separate processes, each with a default 60000ms deadline and 1 MiB combined log limit. Use --timeout-ms for a different deadline. Module state is isolated; the working filesystem, environment and permissions are not. Container/job limits remain responsible for spawned descendants.

## Verdict and exit-code policy

- 0: verified fixed, or another command completed successfully.
- 1: still_failing, diverged, reproduced capture/replay failure, or different traces.
- 2: cannot_judge, cannot_reproduce, timeout/infrastructure error, invalid options or unsupported export-eval.

Only fixed should satisfy a fix-verification gate. Do not use blanket success fallbacks or turn cannot_judge into pass. Recording a known failure is the special case: explicitly inspect its expected exit 1 and saved failure evidence before proceeding.

## Protect evidence

Tapes may contain prompts, code, environment values, tool output and secrets. Redact/allowlist consistently at capture boundaries, keep access restricted, choose short retention, and avoid public uploads. Seals detect accidental changes but are not proof of trusted origin. A tape downloaded from an untrusted PR remains untrusted even if sealed.

In-memory `record()` has no journal; use `--file-backed` in v0.4.0 for journaling. SDK `recordFile()` journals completed calls; recovery yields an incomplete inspection copy, never fix evidence. If capture dies, classify missing or recovered evidence as unverifiable. Never infer fixed from an absent tape.

## File-backed CI (v0.4.0)

The source CLI adds `record AGENT TAPE --file-backed` and `verify TAPE BASELINE CANDIDATE --file-backed --match strict`. Keep the baseline and candidate in separate build directories as above. Both CLI paths use independent workers, reproduce the baseline first and keep violations even if caught. File-backed verify rejects incomplete/scrubbed evidence before importing modules. Its default decoded limit is 512 MiB with a 64 MiB per-record cap; the default in-memory CLI still refuses materialized evidence above 64 MiB.

Use `--format github-md` to save verification output into a step summary. Do not feed compact file-run summaries to TraceDiff; compare genuine captured files. Both v0.4.0 packages include these flags, or you can call the SDK `verifyFile()` in your own trusted harness. See [migration and limits](upgrade-0.3.md).
