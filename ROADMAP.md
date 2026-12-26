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
- [x] Publish v0.2.0 through GitHub OIDC and verify registry signatures and provenance attestations.

Release status verified on 2026-12-25. See [v0.2.0 release evidence](https://github.com/waqas-rashid1/agent-tape/releases/tag/v0.2.0).

## Next contributions

- Add deterministic model/MCP adapter examples with explicit input contracts and no paid API requirement in tests.
- Add minimized malformed-tape fixtures and deeper matcher/error regressions.
- Improve TraceDiff context and readable terminal output while retaining JSON output for CI.
- Add documentation examples for existing orchestrators without owning their agent loop.
- Measure recording/replay resource use using synthetic workloads before setting performance claims.

## Design work before broader support

Published v0.2.0 adds streaming file integrity/diff, optional sidecars, archives, collected-stream helpers, diagnostics and onboarding. See [the upgrade contract](docs/upgrade-0.2.md). Disk-backed replay, true streaming transport fidelity, concurrent call scheduling, crash recovery and filesystem overlays still need explicit format/semantics design. Current rejection/limits are intentional; do not silently relax them.

The 90-day non-goals in README continue to apply. No dashboard, durable runtime, cloud sandbox, gateway, memory service or full eval product is planned in this phase.
