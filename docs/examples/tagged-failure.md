# Stable tagged application failure identity

From the repository root, run the [tagged failure example](../../examples/tagged-failure.mjs):

```sh
npm run build
node examples/tagged-failure.mjs
```

The example captures a synthetic wrapped response (`model.answer` with fixed request `{ prompt: 'summarize' }`) and throws an application error tagged with `tagFailure(error, 'parser.answer', { routeSuffix: '/answer', assertionId: 'answer-type' })`.

- Changing only the error message still returns `still_failing` because `failureSignature` excludes volatile message text and stacks.
- Changing `assertionId` to `'answer-schema'` or `span` to `'parser.summary'` changes the signature and returns `diverged`.
- All replay runs execute in `full` mode with frozen wrapped callbacks (`liveCalls: { capture: 1, replay: 0 }`).

Failure tags describe where an application error occurred. They do not provide an independent business-correctness oracle, and examples should never include real stack traces or personal data.
