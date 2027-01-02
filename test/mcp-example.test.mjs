import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('MCP example records complete requests and replays both outcomes without the client', () => {
  const demo = fileURLToPath(new URL('../examples/mcp.mjs', import.meta.url));
  const { captured, replay, verification, liveCalls } = JSON.parse(
    execFileSync(process.execPath, [demo], {
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    }),
  );
  const request = {
    server: 'local-inventory',
    tool: 'get_stock',
    arguments: {
      sku: 'widget',
      timestamp: '2026-01-01T00:00:00Z',
      options: { warehouse: 'east', includeReserved: false },
    },
  };

  assert.equal(captured.length, 2);
  assert.deepEqual(captured[0], {
    kind: 'mcp',
    name: 'mcp.local-inventory.get_stock',
    input: request,
    outcome: { ok: true, value: { content: [{ type: 'text', text: '7 in stock' }] } },
  });
  assert.equal(captured[1].kind, 'mcp');
  assert.equal(captured[1].name, 'mcp.local-inventory.get_stock');
  assert.deepEqual(captured[1].input, {
    ...request,
    arguments: { ...request.arguments, sku: 'missing-widget' },
  });
  assert.equal(captured[1].outcome.ok, false);
  assert.equal(captured[1].outcome.error.message, 'Unknown SKU: missing-widget');
  assert.equal(captured[1].outcome.error.properties.code, 'MCP_TOOL_ERROR');
  assert.deepEqual(replay, { matchesCapture: true, consumed: 2, remaining: 0, liveCalls: 0 });
  assert.deepEqual(liveCalls, { capture: 2, verification: 0 });

  assert.equal(verification.newTool.verdict, 'cannot_judge');
  assert.equal(verification.newTool.callName, 'mcp.local-inventory.list_warehouses');
  assert.equal(verification.changedArguments.verdict, 'cannot_judge');
  assert.equal(verification.changedArguments.callName, 'mcp.local-inventory.get_stock');
});
