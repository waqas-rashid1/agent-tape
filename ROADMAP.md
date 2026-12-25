# Roadmap

AgentTape prioritizes coding-agent I/O fidelity, sealed portability, TraceDiff and honest verdicts. This roadmap describes scope; it is not a delivery-date promise.

## Supported contract

Sequential, awaited JSON boundaries on Node 22/24; frozen replay; strict matching by default; local artifacts; generic wrappers around existing runtimes. Deployment means installing packages in a Node application or CI runner. Read README limitations before adoption.

## Release gates

- [x] All five verdicts with baseline-first verification and persistent violations.
- [x] Real filesystem/Git/shell example and offline installed-package smoke test.
- [x] Separate CLI workers, deadlines, JSON stdout and bounded logs.
- [x] Atomic no-overwrite artifacts and bounded UTF-8/schema reads.
- [x] Source installation, API, workflow, troubleshooting and contribution guides.
- [x] Automated package assembly and GitHub/npm release workflows.
- [x] Confirm Linux/macOS/Windows Node 22/24 CI for the readiness PR.
- [x] Merge readiness PR #2 after all checks pass, using the owner-approved one-time admin exception; restore review and admin protection.
- [x] Publish the first GitHub Release and verify downloaded assets.
- [x] Owner created npm organization agent-tape with npm account waqas-rashid; package scope updated to @agent-tape/\*.
- [x] Owner enables npm 2FA, publishes initial packages and configures trusted publishers.
- [x] Verify public npm installation, CLI, TypeScript declarations and replay verdicts for 0.1.0.
- [x] Publish v0.1.1 through GitHub OIDC and verify registry signatures and provenance attestations.

Release status verified on 2026-12-26: [v0.2.0 is published with provenance](https://github.com/waqas-rashid1/agent-tape/releases/tag/v0.2.0). v0.3.0 is in source development.

## v0.3 source work

- File-backed full/partial replay and capture, with compact worker messages.
- Durable journals and inspection-only crash recovery; incomplete evidence cannot certify fixes.
- Pull-based LLM chunks with recorded EOF/cancellation and optional replay timing.
- Explicit concurrent task groups with deterministic ordered results; legacy sequential matching stays strict.
- Provider-shaped adapters, contributor MCP example, virtual filesystem and golden retry/error fixtures.
- Runnable config, npm 10/11/12 compatibility tests, release documentation consistency checks and CodeQL workflow.
- Automatic Dependabot security updates and merged-branch cleanup enabled.

## Explicit boundaries

See [v0.3 semantics](docs/upgrade-0.3.md). Independent tasks can use parallelCalls; arbitrary interleaved/nested boundaries still fail closed. FileOverlay is a virtual adapter, not interception of shell/native filesystem operations. Journal recovery preserves completed records; it never resumes external effects or claims an incomplete run finished. Live application tests remain necessary to validate changes to repository code. None of these capabilities is a sandbox or a universal correctness oracle.

## Next contribution opportunities

- Additional provider and orchestration examples using explicit, complete JSON contracts.
- Cross-platform large-tape performance evidence on representative real payloads.
- Deeper malformed-input and interrupted-process fixtures without weakening verdict guards.

The 90-day non-goals in README continue to apply. No dashboard, durable runtime, cloud sandbox, gateway, memory service or full eval product is planned in this phase.
