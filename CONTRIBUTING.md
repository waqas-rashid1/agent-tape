# Contributing to AgentTape

Help make coding-agent fixes reproducible and honest. Start with a small issue, explain the failure, and preserve the replay contract.

## Pick a useful change

Read [architecture](docs/architecture.md), [roadmap](ROADMAP.md), and the [integration contract](docs/integration.md). Choose a [good first issue](https://github.com/waqas-rashid1/agent-tape/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22), or discuss a proposal before substantial work. Maintainers triage issues into fidelity, artifacts, TraceDiff, verdicts, runtime independence and local-first usability. Defer work that does not strengthen one of those pillars.

## Set up

Use Node 22.15+ or 24, npm and Git (the development suite uses Vitest and native zstd). Fork the repository if you do not have write access.

```sh
git clone https://github.com/waqas-rashid1/agent-tape.git
cd agent-tape
npm ci
git switch -c fix/describe-the-change
npm run check
```

`npm run check` runs TypeScript build, SDK/CLI regressions, offline installed-package tests and the real-repository workflow. `npm run format:check` verifies formatting. Use `npm run format` to apply formatting. `npm run pack` produces installable tarballs and checksums in ignored artifacts/. There are no runtime dependencies in core and no postinstall requirement.

CI exercises Node 22/24 on Linux/macOS/Windows. Keep scripts portable: prefer Node APIs over platform-specific shell tools, and use explicit argv when spawning commands. Git is required for the repository demo. Tests use synthetic data and no paid API keys.

## Development and testing

Write meaningful regressions for behavioral changes, especially cases that could produce false fixed. Test source tape validation, boundary order, changed inputs, caught errors and baseline reproduction when relevant. Check the compiled API through `npm run test:packages` after changing exports or packaging.

Keep JSON inputs complete and portable. Never silently default to structural matching. Tape format or normalization changes require a compatibility explanation and fixture coverage. CLI stdout defaults to machine-readable JSON when redirected; diagnostics belong on stderr. Keep old tapes synthetic and private source data out of fixtures.

## Submit a pull request

Use `feat/…`, `fix/…` or `docs/…` branches and focused Conventional Commit messages. The PR should state the concrete problem, final behavior, product pillar, validation commands and limitations. Add a changelog entry for user-facing changes. Do not commit dist files, node_modules, credentials or private recordings. Tests may commit small synthetic tapes only under test/fixtures/.

Main requires one approving review, passing `test (22)` and `test (24)` checks, resolved conversations and up-to-date branches. Rules apply to admins. Do not bypass review as routine workflow. The PR author cannot supply their own independent approval; maintainers must arrange a separate reviewer. Other OS checks run under a portability gate, required by both test checks.

Maintainer: @waqas-rashid1. Release ownership and first-time npm setup are documented in [releasing](docs/releasing.md). Versions before 1.0 may evolve; document behavior changes clearly and follow the compatibility contract.

## Community and security

Ask questions in [Discussions](https://github.com/waqas-rashid1/agent-tape/discussions). Use issue forms for bugs/features. Follow [the Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through the [private channel](SECURITY.md), never in public issues. Contributions are accepted under Apache-2.0.

New regressions use Vitest (`npm run test:vitest`); legacy node:test compatibility fixtures remain in `npm test`. Run `npm run lint` for TypeScript and formatting checks. Reproduce performance measurements using [benchmarks](benchmarks/README.md), and report workload, runtime and memory scope with any performance claim.

### Focused test loop

Tests import compiled package exports from `dist/`, so rebuild after editing TypeScript sources before running a single file:

```sh
npm run build
npx vitest run test/cli-help.vitest.mjs
node --test test/core.test.mjs
```

After changing public exports or package metadata, run the offline package smoke check:

```sh
npm run test:packages
```

Quick single-file runs do not replace the required pre-PR checks. Before opening a pull request, run:

```sh
npm run check
npm run format:check
```
