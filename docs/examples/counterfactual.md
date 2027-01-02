# Counterfactual overrides (exploratory only)

From the repository root, run the [counterfactual example](../../examples/counterfactual.mjs):

```sh
npm run build
node examples/counterfactual.mjs
```

The example records a synthetic failure where `tool.fetch_config` returns `{ retries: 0 }`. It then replays the same orchestration in `counterfactual` mode with an override at zero-based step `0` returning `{ retries: 2 }`.

- The application returns `{ status: "ok", retries: 2 }` with `counterfactualFailure: null`, while the output labels the run `exploratory: true` and `verdict: null` (never `fixed`).
- No live callback runs during counterfactual replay (`liveCalls.counterfactual: 0`), and the original tape remains unchanged (`tapeUnchanged: true`).
- Normal verification of the unchanged failing orchestration still returns `still_failing`.

Overrides are full replacement outcome envelopes, not JSON Patch operations or filesystem mutations. Counterfactual runs are exploratory evidence only and cannot certify a fix.
