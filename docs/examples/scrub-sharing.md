# Inspection-only scrubbed sharing copy

From the repository root, run the [scrubbed sharing copy example](../../examples/scrub-sharing.mjs):

```sh
npm run build
node examples/scrub-sharing.mjs
```

The example captures a synthetic failing tape containing an obviously fake `password` field, creates a separate scrubbed copy with `scrubTape`, writes it to a temporary file, and attempts verification with `verifyFile`.

- The original in-memory tape stays unchanged; only the separate copy replaces the `password` value with `[REDACTED]`, sets `scrubbed: true`, and records redaction metadata.
- The printed JSON contains only safe summary metadata and never prints the original sensitive-looking value.
- `verifyFile` rejects the scrubbed copy with `cannot_reproduce` before invoking either the baseline or candidate orchestration (`invocations: { baseline: 0, candidate: 0 }`).

`scrubTape` uses best-effort pattern recognition and does not guarantee that every secret is removed. Inspect sharing copies manually, prefer capture-time allowlists, and keep original private tapes for fix verification.
