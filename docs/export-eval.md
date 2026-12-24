# Future eval bridge (draft, not implemented)

`agenttape export-eval` is a discoverable stub. It prints `not_implemented`, links this specification and exits 2. It does not create files or claim compatibility with any eval service.

A future JSONL export could emit one case per sealed failing tape:

- `schemaVersion`: bridge version independent of tape format
- `caseId`: stable artifact digest and failure signature
- `sourceTape`: portable reference plus verified seal digest
- `input`: explicitly selected, redacted user task
- `expectedFailure`: original failure descriptor
- `constraints`: strict/structural profile, boundary kinds, snapshot binding
- `evidence`: baseline reproducibility and replay verdict, without interpreting cannot_judge as pass

Open questions: redaction provenance, assertion mapping, provider-neutral dataset format and adapters. No Spec2Eval engine, dataset hosting, model grader or benchmark claims are in the first 90-day scope. Export must require explicit field selection and must never ship secrets by default.
