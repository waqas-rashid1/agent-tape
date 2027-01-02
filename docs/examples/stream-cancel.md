# Pull-stream cancellation and frozen replay

From the repository root, run the [stream cancellation example](../../examples/stream-cancel.mjs):

```sh
npm run build
node examples/stream-cancel.mjs
```

The example wraps an async generator with `streamLlm` using a deterministic clock (`() => 1`), pulls one chunk, and breaks out of the `for await` loop.

- Capture records `['model.next', 'model.return']`, opens the live generator once, and runs its `finally` block once (`opened: 1`, `closed: 1`).
- Full replay returns the same consumed chunk (`[{ text: 'first' }]`) with zero live source openings or closures (`opened: 0`, `closed: 0`).

Changing pull or cancellation behavior (for example, consuming a second chunk instead of breaking early) can leave recording bounds. `streamLlm` records explicit adapter-visible pull and return boundaries and does not recreate hidden TCP/TLS transport framing.
