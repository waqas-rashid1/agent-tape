import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('preserves non-text tool bytes through encodeBinary/decodeBinary in capture and full replay', () => {
  const demo = fileURLToPath(new URL('../examples/binary-tool.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });
  expect(JSON.parse(output)).toEqual({
    mode: 'full',
    callName: 'tool.read_bytes',
    envelope: {
      encoding: 'base64',
      data: 'AP8NCg==',
      byteLength: 4,
    },
    bytes: {
      capture: [0, 255, 13, 10],
      replay: [0, 255, 13, 10],
      byteLength: 4,
    },
    liveCalls: {
      capture: 1,
      replay: 0,
    },
    note: 'Base64 is a lossless JSON representation, not redaction, encryption, or automatic shell interception.',
  });
});
