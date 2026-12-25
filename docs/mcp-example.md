# Record and replay an MCP tool

From a checkout of AgentTape, run the [local MCP example](../examples/mcp.mjs):

```sh
npm ci
npm run build
node examples/mcp.mjs
```

The example uses a fake client and needs no MCP SDK, server, or credentials. It records two sequential `get_stock` requests to the `local-inventory` server. The first succeeds. The second returns an MCP tool result with `isError: true`, which the wrapped callback converts to an `Error` with a JSON `code` field. Letting that error reach the orchestration gives verification a failure to reproduce.

Full replay consumes both calls, reproduces both outcomes, and reports `replay.liveCalls: 0`. Verification reports `cannot_judge` for the new `list_warehouses` tool and for a request with a changed `timestamp`. The example uses the default strict matching in both cases.

For a real client, keep client creation, connection, and tool execution inside wrapped live callbacks. Use a stable name such as `mcp.local-inventory.get_stock` and pass the server identity, tool name, and complete JSON arguments to the boundary. Preserve the JSON result your orchestration needs, including `isError` if it handles tool errors as data. Await each wrapped call before starting the next one.
