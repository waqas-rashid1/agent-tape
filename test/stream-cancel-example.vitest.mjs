import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('records early pull-stream cancellation and replays the consumed chunk without reopening the source', () => {
  const demo = fileURLToPath(new URL('../examples/stream-cancel.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [demo], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });
  expect(JSON.parse(output)).toEqual({
    mode: 'full',
    calls: ['model.next', 'model.return'],
    consumed: {
      capture: [{ text: 'first' }],
      replay: [{ text: 'first' }],
    },
    source: {
      capture: { opened: 1, closed: 1 },
      replay: { opened: 0, closed: 0 },
    },
    note: 'Changing pull or cancellation behavior can leave recording bounds; streamLlm records explicit pulls and does not recreate hidden TCP/TLS transport framing.',
  });
});
