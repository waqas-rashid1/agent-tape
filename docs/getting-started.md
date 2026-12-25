# Getting started

AgentTape runs in your Node process or CI job; no database or hosted service is required. Node.js 22 or 24 and npm are required. The repository workflow example also needs Git.

## Run from source now

```sh
git clone https://github.com/waqas-rashid1/agent-tape.git
cd agent-tape
npm ci
npm run demo
```

`npm run demo` builds both packages, records an intentional parser failure, then prints a `fixed` verdict for the corrected orchestration. The model is a local fake; no API key or paid service is involved.

Run the real filesystem/Git/shell example:

```sh
npm run demo:workflow
```

It creates a temporary repository, writes source and a test, runs `git status` and `node --test`, and cleans up. The baseline mistakenly parses TAP as JSON. Verification checks a parser fix using the recorded filesystem/Git/shell outcomes. It does not claim to retest modified repository code. The helper removes its temporary tape after verification.

## Keep a tape and inspect it

```sh
# Build if not already built.
npm run build
# Expected exit 1: a failing run is the evidence we want to capture.
npx --no-install agenttape record examples/repository/baseline.mjs failure.tape.jsonl
# Expected exit 1: the same failure reproduces.
npx --no-install agenttape replay failure.tape.jsonl examples/repository/baseline.mjs
# Expected exit 0 and verdict fixed.
npx --no-install agenttape verify failure.tape.jsonl examples/repository/baseline.mjs examples/repository/candidate.mjs
```

These commands should be run separately: a shell configured to stop at the first failing command will intentionally stop after recording. Choose a new filename for each recording; tapes cannot be overwritten.

## Install a release without the monorepo

Once a GitHub Release exists, download **both matching tarballs** and `SHA256SUMS` from the [releases page](https://github.com/waqas-rashid1/agent-tape/releases). Verify checksums with `sha256sum -c SHA256SUMS` on Linux, `shasum -a 256 -c SHA256SUMS` on macOS, or PowerShell `Get-FileHash` on Windows. Compare against a trusted release page; a checksum alone is not authenticity proof.

```sh
npm init -y
npm install --ignore-scripts ./agent-tape-core-0.2.0.tgz ./agent-tape-cli-0.2.0.tgz
npx --no-install agenttape --version
```

Replace filenames with the release you downloaded. Tarballs include compiled ESM, declarations, source, licenses and package READMEs. No postinstall or build script runs in your application. Version 0.2.0 is also published on npm and has passed fresh installation, CLI, declaration and replay checks.

The equivalent registry install is `npm install --save-exact @agent-tape/core@0.2.0 @agent-tape/cli@0.2.0`. Pin versions and commit your lockfile for CI. See [release operations](releasing.md) for first-time npm setup.

## Integrate your agent

An agent module exports `async function run(session)`. Put every external effect behind a wrapper, with stable names and complete JSON inputs. Start with [the API reference](api.md) and [integration contract](integration.md), then follow [the CI recipe](ci.md).

The CLI runs baseline and candidate in separate processes with a 60-second deadline each. `--timeout-ms` accepts 1–3600000. This is process isolation for module state, not a sandbox; both processes retain your permissions and environment. Use a container or restricted runner for untrusted projects. Avoid top-level module side effects.

## Five-minute onboarding (v0.2.0)

After installing v0.2.0 or building from source, run:

```sh
npx --no-install agenttape init my-agent-demo
npx --no-install agenttape doctor my-agent-demo
npx --no-install agenttape record my-agent-demo/agenttape/baseline.mjs my-agent-demo/failure.tape.jsonl --chain
# Run separately: the intentional recording failure exits 1.
npx --no-install agenttape verify my-agent-demo/failure.tape.jsonl my-agent-demo/agenttape/baseline.mjs my-agent-demo/agenttape/candidate.mjs --match strict
```

Expected verification: `fixed`, exit 0. The scaffold uses a local fake model; no keys or spending are needed. Generated CI paths are relative to the generated directory, so copy that directory's contents into the root of your own project and install matching packages before enabling the workflow. The config is a reference, not implicit CLI configuration. The Vitest snippet is optional; install Vitest and include its file in your test configuration.

Use `verify TAPE` for integrity only. Use `diff A B --html report.html` for offline inspection, `--json` for CI parsing, or `--format github-md` for a Markdown summary. `--match structural` is opt-in; `--mode partial` makes live model calls and still requires matching tool inputs. Read the [complete upgrade contract](upgrade-0.2.md) before using redaction, sidecars, archives or relaxed matching. These commands are included in published v0.2.0.

## v0.3 source workflow

Build the source checkout first. `agenttape verify` with no paths now reads `agenttape.config.json`. Use `--config /path/to/agenttape.config.json` for another project; all paths resolve relative to that file. Command flags override the configured match profile.

```sh
npx --no-install agenttape record --config my-agent-demo/agenttape.config.json --disk
# Expected exit 1 above. Run this separately.
npx --no-install agenttape verify --config my-agent-demo/agenttape.config.json --disk
```

See [v0.3 APIs and limitations](upgrade-0.3.md). Contributor tooling supports npm 10, 11 and 12; npm 12 requires Node 22.22.2+ or 24.15+ within our supported Node lines.
