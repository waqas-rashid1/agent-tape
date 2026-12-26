import { Session, parseTape, record, sealTape, traceDiff, verify } from '@agent-tape/core';

// A local stand-in for one MCP client. No transport or credentials are needed.
const server = 'local-inventory';
let liveCalls = 0;
const client = {
  async callTool({ name, arguments: { sku } }) {
    liveCalls++;
    if (name === 'get_stock' && sku === 'widget') {
      return { content: [{ type: 'text', text: '7 in stock' }] };
    }
    return { isError: true, content: [{ type: 'text', text: `Unknown SKU: ${sku}` }] };
  },
};

function callTool(session, tool, args) {
  const wrapped = session.wrapMcp(`mcp.${server}.${tool}`, async (request) => {
    const result = await client.callTool({ name: request.tool, arguments: request.arguments });
    // This orchestration treats an MCP execution error as a failure.
    if (result.isError) {
      throw Object.assign(new Error(result.content[0].text), { code: 'MCP_TOOL_ERROR' });
    }
    return result;
  });
  return wrapped({ server, tool, arguments: args });
}

const stockArgs = {
  sku: 'widget',
  timestamp: '2026-01-01T00:00:00Z',
  options: { warehouse: 'east', includeReserved: false },
};

async function baseline(session) {
  await callTool(session, 'get_stock', stockArgs);
  await callTool(session, 'get_stock', { ...stockArgs, sku: 'missing-widget' });
}

const tape = parseTape(sealTape(await record(baseline)));
const captureCalls = liveCalls;

const replay = await new Session({ mode: 'full', tape }).run(baseline);
const replayCalls = liveCalls - captureCalls;
const callsBeforeVerification = liveCalls;

const newTool = await verify(tape, baseline, async (session) => {
  await callTool(session, 'get_stock', stockArgs);
  await callTool(session, 'list_warehouses', {});
});
const changedArguments = await verify(tape, baseline, async (session) => {
  await callTool(session, 'get_stock', { ...stockArgs, timestamp: '2026-01-02T00:00:00Z' });
});

console.log(
  JSON.stringify(
    {
      captured: tape.calls.map(({ kind, name, input, outcome }) => ({
        kind,
        name,
        input,
        outcome,
      })),
      replay: {
        matchesCapture: !replay.violation && traceDiff(tape, replay.tape) === null,
        consumed: replay.consumed,
        remaining: replay.remaining,
        liveCalls: replayCalls,
      },
      verification: { newTool, changedArguments },
      liveCalls: { capture: captureCalls, verification: liveCalls - callsBeforeVerification },
    },
    null,
    2,
  ),
);
