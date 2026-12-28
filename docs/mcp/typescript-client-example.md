# TypeScript client example

A script that signs in with a [service credential](authentication.md#scripts-and-servers-service-credentials),
looks at what it may do, reads the vehicles and logs a fill-up. Give the credential "See your vehicles",
"See fill-ups" and "Add, change and delete fill-ups".

```bash
npm install @modelcontextprotocol/client
export AUTOMATE_MCP_URL=https://automate.example.com/api/v1/mcp
export AUTOMATE_CLIENT_ID=...
export AUTOMATE_CLIENT_SECRET=...
```

```ts
import { randomUUID } from "node:crypto";

import {
  Client,
  ClientCredentialsProvider,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

const url = new URL(process.env.AUTOMATE_MCP_URL!);
const client = new Client(
  { name: "fuel-logger", version: "1.0.0" },
  { versionNegotiation: { mode: "auto" } },
);
await client.connect(
  new StreamableHTTPClientTransport(url, {
    // Finds the token endpoint, gets a token and renews it.
    authProvider: new ClientCredentialsProvider({
      clientId: process.env.AUTOMATE_CLIENT_ID!,
      clientSecret: process.env.AUTOMATE_CLIENT_SECRET!,
      // The secret is only ever sent to this server.
      expectedIssuer: url.origin,
    }),
  }),
);

/** Calls a tool and returns its data, or throws its error. */
async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(JSON.stringify(result.content));
  return (result.structuredContent as { data: any }).data;
}

const { tools } = await client.listTools();
console.log(tools.map((tool) => tool.name));

const [vehicle] = await call("list_vehicles");
console.log(await call("get_fuel_analytics", { vehicleId: vehicle.id }));

// The id is made once: sending this again after a lost answer doesn't add a second fill-up.
const record = {
  id: randomUUID(),
  filledAt: new Date().toISOString(),
  odometerKm: vehicle.odometerKm + 400,
  fuelType: vehicle.fuelType,
  quantity: "30",
  pricePerUnit: "100",
  totalAmount: "3000",
  isFullTank: true,
};
console.log(await call("create_fuel_record", { vehicleId: vehicle.id, record }));

await client.close();
```

An app that people sign in to passes the SDK's `OAuthClientProvider` as `authProvider` instead.
`apps/api/test/mcp-auth.e2e-spec.ts` runs that whole flow, and `test/mcp-tools.e2e-spec.ts` shows how a
client answers the question before a delete.
