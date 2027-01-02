# Binary tool envelopes

From the repository root, run the [binary tool example](../../examples/binary-tool.mjs):

```sh
npm run build
node examples/binary-tool.mjs
```

The example wraps a fake tool (`tool.read_bytes`) that returns `encodeBinary(bytes)` for `[0x00, 0xff, 0x0d, 0x0a]` (NUL, `0xff`, CR, LF) instead of a raw `Buffer` boundary value.

- Capture records the JSON envelope `{ encoding: "base64", data: "AP8NCg==", byteLength: 4 }` and decodes the exact 4 bytes (`liveCalls.capture: 1`).
- Full replay decodes the same 4 bytes without invoking the tool callback (`liveCalls.replay: 0`).

Base64 is only a lossless JSON representation. It is not redaction, encryption, or automatic shell interception.
