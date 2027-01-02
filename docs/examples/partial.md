# Partial replay with an offline fake model

From the repository root, run the [partial replay example](../../examples/partial.mjs):

```sh
npm run build
node examples/partial.mjs
```

The example records an intentional failure with one tool call (`tool.lookup`) and one fake model call (`model.answer`). It then runs `verify(tape, baseline, candidate, 'strict', 'partial')` twice without network access or credentials.

- In `fixed`, baseline runs in `full` mode with zero live callbacks. Only the candidate model callback executes (`candidate.model: 1`); the tool callback stays frozen (`candidate.tool: 0`). Because both requests still match under strict mode, the changed fake model response yields `fixed`.
- In `changedTool`, the candidate requests a different tool key before calling the model. Strict matching rejects the changed request with `cannot_judge` and `callName: "tool.lookup"`.

Unlike `full` replay, `partial` mode invokes candidate model callbacks live. When wired to a real provider, those live model calls may cost money and depend on external availability.
