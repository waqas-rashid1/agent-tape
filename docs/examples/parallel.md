# Explicit parallel task group (offline)

From the repository root, run the [parallel group example](../../examples/parallel.mjs):

```sh
npm run build
node examples/parallel.mjs
```

The example runs three independent fake tasks in a single `parallelCalls` group named `inventory.batch` with `concurrency: 2`. The middle task throws an error carrying `code: "NOT_FOUND"`, while the other two succeed.

- Recorded outcomes are returned as an ordered array matching the task-description order (`["a", "b", "c"]`), including both success and failure envelopes, without relying on wall-clock completion order.
- Replaying the recorded group in `full` mode executes zero additional task callbacks (`liveCalls.replay: 0`) and returns identical outcome envelopes (`outcomesMatch: true`).

`parallelCalls` provides explicit grouped concurrency only. The outer orchestration remains sequential; nested session wrappers and arbitrary concurrent boundaries are unsupported.
