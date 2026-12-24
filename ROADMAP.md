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
- [ ] Confirm Linux/macOS/Windows Node 22/24 CI for the readiness PR.
- [ ] Review and merge the readiness PR under main protection.
- [ ] Publish the first GitHub Release and verify downloaded assets.
- [x] Owner created npm organization agent-tape with npm account waqas-rashid; package scope updated to @agent-tape/\*.
- [ ] Owner enables npm 2FA, publishes initial packages and configures trusted publishers.
- [ ] Execute first automated npm publish and verify public installation.

These unchecked gates must not be described as completed production validation. Update this list when evidence exists.

## Next contributions

- Add deterministic model/MCP adapter examples with explicit input contracts and no paid API requirement in tests.
- Add minimized malformed-tape fixtures and deeper matcher/error regressions.
- Improve TraceDiff context and readable terminal output while retaining JSON output for CI.
- Add documentation examples for existing orchestrators without owning their agent loop.
- Measure recording/replay resource use using synthetic workloads before setting performance claims.

## Design work before broader support

Streaming event fidelity, concurrent call scheduling, crash recovery, filesystem overlays and large-tape streaming need explicit format/semantics design before implementation. Current rejection/limits are intentional; do not silently relax them.

The 90-day non-goals in README continue to apply. No dashboard, durable runtime, cloud sandbox, gateway, memory service or full eval product is planned in this phase.
