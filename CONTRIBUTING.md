# Contributing

Focus on replay fidelity, sealed portability, TraceDiff, honest verdicts, runtime independence and TypeScript/local-first usability. Explain which of these your PR strengthens. Defer unrelated work.

1. Open an issue for substantial design changes. Do not include secrets or raw private tapes.
2. Branch from `main` using `feat/…`, `fix/…` or `docs/…`. Never push incomplete work directly to main. Submit a PR; maintainer review and passing CI are required before merge.
3. Use focused commits, preferably Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`). Include relevant changelog entries for user-facing changes.
4. Run `npm ci` and `npm test` on Node 22+. TypeScript strict checking is part of the build. Add meaningful regression tests for matcher/verdict/tape changes, especially false `fixed` cases.
5. Describe the problem, behavior change, validation and limitations. Preserve strict matching as the CI default. Changes to artifact semantics must document compatibility.

No credentials, generated dist files, node_modules or private recordings in commits. Use synthetic data for tests. Keep public APIs JSON-portable. A `fixed` verdict must never survive an unrecorded call.

Main is protected with one required approving review, passing `test (22)` and `test (24)` checks, up-to-date branches, resolved review conversations, and no force pushes or deletions. These rules apply to admins too. Maintainers should preserve those settings as the project evolves. The initial empty main commit exists only as the bootstrap PR base; implementation changes enter through PRs.

Contributions are licensed under Apache-2.0. Follow the Code of Conduct.
