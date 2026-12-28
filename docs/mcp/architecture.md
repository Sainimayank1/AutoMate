# MCP server: architecture

The MCP server is one more way into the existing API, in `apps/api/src/modules/mcp`. It holds no
business rules and never touches the database for records.

```text
AI app ── HTTPS ──> /api/v1/mcp ── McpEnabledGuard, McpAuthGuard ──> SDK handler ─┐
Assistant (in process) ── McpClientService ───────────────────────────────────────┤
                                                                                  v
                                       McpServerFactory (only the tools the scopes allow)
                                                                                  v
                                       McpExecutor (scope, timeout, safe errors, log line)
                                                                                  v
                                       RouteCaller ── VehicleAccessGuard ──> REST controller method
                                                                                  v
                                                                   the same services as the web app
```

| Path                      | Holds                                                                   |
| ------------------------- | ----------------------------------------------------------------------- |
| `mcp.controller.ts`       | `/mcp` and `/health/mcp`                                                |
| `auth/`                   | Tokens, the OAuth endpoints and their metadata, the endpoint's guard    |
| `connected-apps.*`        | Settings → Connected apps and the consent page's API                    |
| `server/`                 | Server factory, executor, route caller, registry, resources and prompts |
| `tools/<domain>.tools.ts` | The tools                                                               |
| `client/`                 | The in-process client                                                   |

Shared types and the permission list are in `packages/shared/src/integrations`.

## Decisions

**Tools run the REST routes' own handlers.** `RouteCaller` builds the request a route would get, runs
the real `VehicleAccessGuard` with that route's `@VehicleAccess` rule, then calls the controller
method, then the interceptor that writes the vehicle's history. A tool therefore can't allow more than
its route, and a rule changed on a route changes for the tool. Calling services directly would have
meant writing every access rule a second time.

An HTTP request also passes the validation pipe and per-route rate limits, and a tool call doesn't.
Tools validate with the same shared zod schemas (made strict: unknown fields are refused), and each
connection has its own rate limit. Trips on a map route are refused, since they call an outside
routing service whose limit sits on the route.

**One difference from REST:** a list filtered by a vehicle the user has no access to is empty in REST
and "Vehicle not found" here, because an AI would report an empty list as "no expenses".

**SDK v2.** `@modelcontextprotocol/server`, `/node` and `/client` 2.x are the official TypeScript
SDK's stable line, and implement the 2026-07-28 specification. The v1 package
(`@modelcontextprotocol/sdk`) gets maintenance only. Clients of the 2025 protocol versions are served
too, by the SDK's stateless fallback.

**Stateless.** The 2026-07-28 specification has no protocol sessions. Each POST is answered on its
own by a server built for that identity, so several API instances need nothing shared. `GET` and
`DELETE` answer 405.

**A small OAuth server.** MCP requires OAuth 2.1, AutoMate had no authorization server, and the SDK's
own OAuth server helpers are deprecated. What was added reuses AutoMate's accounts, sign-in, token
hashing and JWT signing: registration, token and revocation endpoints, two metadata documents and a
consent page. A separate identity provider would be a second account system to run for every
self-hosted copy.

## Adding a tool

1. Add it to its domain's file in `tools/` with `defineTool`: name, description for the model, scope,
   kind, zod input, and `run`, which calls a controller method through `call`.
2. A new domain gets its own file, listed in `mcp-tool.registry.ts`; a new scope goes in `MCP_SCOPES`.
3. A `delete`, and anything that gives or takes away access, also needs `confirm`, the question a person
   answers first.
4. `test/mcp-tools.e2e-spec.ts` runs every read tool by itself. Add a write or a role rule there.

The server, resources, consent page and settings pick it up without changes.
