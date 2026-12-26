import { it, expect } from 'vitest';
import {
  record,
  scrubTape,
  parseTape,
  sealTape,
  verify,
  encodeBinary,
  decodeBinary,
  boundaryPath,
  collectLlmStream,
  requireMcpSuccess,
  Session,
} from '@agent-tape/core';
it('scrubs nested JSON, multiline keys, escaped quotes, base64, credentials and env assignments', async () => {
  const token = 'sk-' + 'A'.repeat(30);
  const contents = {
    nested: JSON.stringify({ message: 'say "' + token + '"' }),
    base64: Buffer.from('Bearer ' + token).toString('base64'),
    pem: '-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----',
    env: 'hello\nAPI_KEY=' + token + '\n',
    url: 'https://user:pass@example.com/a',
    email: 'private@example.com',
    aws: 'AKIA' + 'A'.repeat(16),
    authorization: 'private',
  };
  const tape = await record((s) => s.wrapTool('read', () => contents)(null));
  const scrubbed = scrubTape(tape);
  expect(sealTape(scrubbed)).not.toContain(token);
  expect(sealTape(scrubbed)).not.toContain('private@example.com');
  expect(Buffer.from(scrubbed.calls[0].outcome.value.base64, 'base64').toString()).not.toContain(
    token,
  );
  expect(scrubbed.header.redaction.count).toBeGreaterThanOrEqual(8);
  expect(parseTape(sealTape(scrubbed))).toEqual(scrubbed);
  expect(tape.calls[0].outcome.value).toEqual(contents);
});
it('refuses ambiguous secret keys and malformed manifests', async () => {
  const tape = await record((s) =>
    s.wrapTool('read', () => ({ 'person@example.com': 'value' }))(null),
  );
  expect(() => scrubTape(tape)).toThrow(/key/);
  tape.header.redaction = { rules: [], count: -1, policyVersion: '1' };
  expect(() => sealTape(tape)).toThrow(/manifest/);
});
it('preserves binary shell data exactly and rejects noncanonical encodings', () => {
  const bytes = Buffer.from([0, 255, 128, 13, 10]);
  expect(decodeBinary(encodeBinary(bytes))).toEqual(bytes);
  expect(() => decodeBinary({ encoding: 'base64', data: '!!!', byteLength: 0 })).toThrow();
  expect(boundaryPath('..\\b', 'C:\\repo\\a', 'win32')).toBe('C:\\repo\\b');
  expect(boundaryPath('../b', '/repo/a', 'posix')).toBe('/repo/b');
  expect(() => boundaryPath('x', 'relative', 'posix')).toThrow();
});
it('collects exact chunk order/timing and freezes the completed stream', async () => {
  let ticks = 0,
    live = 0;
  const run = (s) =>
    s.wrapLlm('stream', async () => {
      live++;
      return collectLlmStream(
        (async function* () {
          yield 'a';
          yield 'b';
        })(),
        () => ticks++,
      );
    })(null);
  const tape = await record(run);
  expect(tape.calls[0].outcome.value.chunks).toEqual([
    { value: 'a', elapsedMs: 1 },
    { value: 'b', elapsedMs: 2 },
  ]);
  await new Session({ mode: 'full', tape }).run(run);
  expect(live).toBe(1);
  await expect(
    collectLlmStream(
      (async function* () {
        yield 'long';
      })(),
      () => 0,
      1,
    ),
  ).rejects.toThrow(/limit/);
});
it('preserves MCP protocol error content in frozen replay', async () => {
  const run = (s) =>
    s.wrapMcp('mcp.test', () =>
      requireMcpSuccess({ isError: true, content: [{ type: 'text', text: 'bad' }] }),
    )(null);
  const tape = await record(run);
  expect((await verify(tape, run, run)).verdict).toBe('still_failing');
  expect(tape.calls[0].outcome.error.properties.result.isError).toBe(true);
});
