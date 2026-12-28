# Using the tools from inside AutoMate

An assistant built into the API can use the same tools through `McpClientService`: a standard SDK
`Client` whose requests go straight to the server code, with no network and no token.

```ts
// The module imports McpModule.
constructor(private readonly mcp: McpClientService) {}

async answer(user: AuthUser, vehicleId: string) {
  const client = await this.mcp.connect(user.id, [
    "automate.vehicles.read",
    "automate.maintenance.read",
  ]);
  try {
    const { tools } = await client.listTools(); // hand these to the model, any provider's
    return await client.callTool({ name: "get_upcoming_maintenance", arguments: { vehicleId } });
  } finally {
    await client.close();
  }
}
```

- `user.id` must be the signed-in user (`@CurrentUser()`), never something the model or the request
  body says. The tools then apply that user's roles.
- Give only the scopes the feature needs. Reading is enough for answering questions.
- Deletes, invitations, role changes and transfers need `capabilities: { elicitation: { form: {} } }` and a handler that asks the person in the
  chat. Without both they are refused.
- It works with `MCP_ENABLED` off, which is about outside apps.
- It has no rate limit of its own: the route that uses it needs one.
- It reaches this server only. It isn't a client for other MCP servers.

Nothing uses it yet: the owner's manual assistant ([assistant.md](../architecture/assistant.md)) answers
from manuals, not from records.
