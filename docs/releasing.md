# Release operations

The repository uses one version for root, @agent-tape/core and @agent-tape/cli, with an exact CLI dependency on core. Core supports ESM on Node 22/24. Releases are explicit maintainer actions after protected-main review and passing CI.

## Current release status

As of 2026-12-26, v0.2.0 is published on GitHub and npm. Its GitHub OIDC publication succeeded, and fresh npm installations, CLI behavior, TypeScript declarations, replay verdicts, registry signatures and provenance attestations were verified. The owner enabled account 2FA and configured both packages to trust waqas-rashid1/agent-tape, workflow publish.yml, environment npm. The first-time steps below are retained for recovery and ownership handover.

## Maintainer preparation

1. Confirm the intended source is on main, all portability/required checks pass, and there are no unresolved correctness issues.
2. Update all three package versions, the CLI's exact core dependency, package-lock.json, CHANGELOG.md, and docs/releases/vVERSION.md through a PR. Update docs/versions.json source version; after publication update its published version and all installation/status guidance. Before 1.0, document breaking contract changes in release notes; format-version changes require explicit compatibility work.
3. Run npm run release:check. This covers build/tests, installed tarballs/declarations, real workflow, formatting and metadata consistency. CI exercises Node 22/24 across Linux/macOS/Windows. Review security advisories and runtime dependency audit results.
4. Verify package contents contain compiled code, declarations, source, README and license, with no tapes, credentials or scratch files. npm run pack writes artifacts/ and SHA256SUMS.

## GitHub Release: no npm account required

Run the Create GitHub release workflow from main with the version already committed in package manifests. It reruns validation, assembles packages, creates tag vVERSION at the checked-out main commit, and uploads two installable tarballs plus checksums. It refuses version mismatches and does not overwrite existing releases. The github-release environment restricts execution to main. Inspect and install the downloaded assets in an empty project using the getting-started guide; record that validation in the release notes.

Do not claim release completion merely because packaging passed locally. If a workflow fails after creating a tag/release, inspect state before retrying. Never replace a published version's bytes silently. Publish a corrected version or explain any withdrawal.

## First-time npm ownership setup (owner action)

1. The npm owner account is waqas-rashid and the organization is agent-tape. Verify your email, enable 2FA, and keep recovery codes privately. GitHub identity remains waqas-rashid1.
2. Organization agent-tape has been created. Confirm that waqas-rashid has owner/publishing rights and enable organization 2FA enforcement once your account has 2FA. Use public packages. The organization provides the @agent-tape scope. This scope supersedes the original @agenttape proposal by the owner’s explicit choice; all shipped packages use @agent-tape/\*. See [npm organization docs](https://docs.npmjs.com/creating-an-organization/).
3. On your own trusted workstation, run npm login and npm whoami. Do not send passwords, 2FA codes or tokens to chat, issues or repository files.
4. Download the reviewed GitHub Release tarballs and verify their checksums. Publish the initial packages interactively, core before CLI:

```sh
npm publish ./agent-tape-core-0.1.0.tgz --access public
npm publish ./agent-tape-cli-0.1.0.tgz --access public
```

Use the actual release version and complete npm's authentication prompts. Package names, organization and publishing rights must already be correct. Publication creates package settings where trusted publishers can be configured; do not publish placeholder packages with different contents under the intended version.

## Configure trusted publishing

For each package on npmjs.com, open Settings → Trusted publishing and choose GitHub Actions:

- Owner: waqas-rashid1
- Repository: agent-tape
- Workflow filename: publish.yml
- Environment: npm
- Permit direct npm publish (this workflow does not use staged publication).

The workflow uses Node 24, requires npm >=11.5.1, and receives a short-lived GitHub OIDC identity. No NPM_TOKEN repository secret is required. See the [official trusted publishing instructions](https://docs.npmjs.com/trusted-publishers/). Use GitHub-hosted runners. Keep the repository URL in package.json aligned with the publishing repository.

Configure the npm GitHub environment to restrict deployment to main and, where supported, require a maintainer approval. GitHub authentication is separate from npm scope ownership; repository admin access cannot create an npm account or grant npm organization rights.

## Automated npm releases

After a GitHub Release exists, run Publish npm packages from main with that release version. It downloads the exact assets, verifies checksums, checks registry version/integrity, and publishes core then CLI with provenance. Matching already-published versions are skipped, allowing recovery from a partial two-package publication; differing bytes at an existing version fail. Prerelease versions use next; stable versions use latest.

If core publishes and CLI fails, correct authentication/configuration and rerun the same workflow; never change the tarballs for an existing version. Independently verify public npm installation and CLI/SDK behavior afterward. A successful GitHub Release does not prove npm publication succeeded.

## Rollback and response

Preserve affected tapes and exact versions privately. Disable an unsafe release workflow if necessary, inform users through a security advisory or issue as appropriate, and publish a corrected patch. Use npm deprecation to explain broken versions; do not promise that unpublish is available or erase existing evidence. Document incident scope, workaround and upgrade path. Main remains protected throughout normal release work.

## Verified publication

v0.2.0 was published through the GitHub OIDC workflow and both npm packages passed registry signature and provenance attestation verification. See the [release evidence](https://github.com/waqas-rashid1/agent-tape/releases/tag/v0.2.0). v0.2.0 has verified publication evidence. v0.3.0 source changes are not published; source versions and public availability are tracked separately in versions.json.
