# Your first TypeScript integration

Use published **@agent-tape/core@0.2.0** to record a parser failure, replay it from a saved tape and verify a fix. The model is a local fake: after installation, the example runs offline without credentials or a provider SDK. Your ordinary functions remain the orchestration; AgentTape only wraps the model boundary.

## Install in a new project

Use Node.js 22 or 24 and npm. From a new directory:

```sh
mkdir agenttape-first-integration
cd agenttape-first-integration
npm init -y
npm pkg set type=module
npm install --save-exact @agent-tape/core@0.2.0
npm install --save-dev --save-exact typescript@7.1.2 @types/node@22
```

Commit your package manifest and lockfile when adopting this in a project. No AgentTape source build, CLI package or service is required for this SDK example.

## Copy and compile the example

Save the complete [first-integration.ts example](../../examples/first-integration.ts) as `first-integration.ts` in your new project. Create `tsconfig.json` alongside it:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "types": ["node"],
    "skipLibCheck": true,
    "outDir": "dist"
  },
  "include": ["first-integration.ts"]
}
```

Run:

```sh
npx --no-install tsc
node dist/first-integration.js
```

The script saves `first-integration.tape.jsonl`, verifies its seal when reading it, and prints:

```json
{
  "tape": "first-integration.tape.jsonl",
  "record": { "calls": 1, "failure": "TypeError" },
  "replay": { "failure": "TypeError", "remaining": 0 },
  "verification": {
    "verdict": "fixed",
    "message": "Original failure gone; all calls matched within tape bounds"
  },
  "modelCalls": { "capture": 1, "replayAndVerify": 0 }
}
```

The complete script exits 0 because the intentional failure was captured and the fix verified. Its assertions fail if replay calls the model, misses the original failure or produces a different verdict. Existing tapes are never overwritten; for another run use `node dist/first-integration.js another.tape.jsonl`.

## What was verified

The fake model returns `{"answer":42}`. The baseline incorrectly calls `.toUpperCase()` on the number. TypeScript's `JSON.parse` return type does not validate the response at runtime. The candidate converts that value to a string before using it, without changing the recorded model request.

`record(baseline)` executes the wrapped fake model once and captures the TypeError. `writeTape` saves the completed run; `readTape` validates it. A full `Session` then re-executes the baseline using frozen model output. Finally, `verify(tape, baseline, candidate)` independently reproduces the baseline before judging the candidate with the same frozen output. Strict matching remains the default; no structural relaxation is needed.

`fixed` means this orchestration fix stayed within the recorded calls. It does not prove the candidate handles every possible model response, or that tests against changed repository code ran live. Run application tests separately for that evidence.

## Apply the boundary to your own code

Replace only the callback inside `wrapLlm` with your model call. Keep the client creation and external effects inside the callback, and include the model, messages and all relevant generation settings in its JSON input. Install any provider SDK in your application; none belongs in `@agent-tape/core`. Use stable names and await each boundary sequentially. Wrap tool, shell, filesystem, Git and MCP effects with their corresponding ports as needed.

Changing the request or adding a new wrapped call makes verification return `cannot_judge` with the exact call name, even if your code catches the boundary error. Returning early before consuming recorded calls is `diverged`; a baseline that cannot reproduce is `cannot_reproduce`. A still-broken candidate is `still_failing`.

Full replay freezes wrapped callbacks only. Imports, unwrapped I/O and your orchestration still run with your permissions: AgentTape is a flight recorder, not a sandbox. v0.2.0 capture/replay holds the tape in memory and does not resume interrupted captures. Treat tapes as sensitive; keep private recordings out of Git and follow the [security policy](../../SECURITY.md).

Continue with the [API reference](../api.md), [integration contract](../integration.md) and [CI recipe](../ci.md).
