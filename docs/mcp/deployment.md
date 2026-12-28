# MCP server: deployment

## Turning it on

| Variable                 | Default              | Description                                                           |
| ------------------------ | -------------------- | --------------------------------------------------------------------- |
| `MCP_ENABLED`            | `false`              | The MCP server, its OAuth endpoints and new connections               |
| `MCP_REQUEST_TIMEOUT_MS` | `30000`              | A tool call taking longer is answered with `TIMEOUT` (1000 to 120000) |
| `APP_API_URL`            |                      | The API's public origin. With MCP on, production needs it, as `https` |
| `APP_WEB_URL`            | first `FRONTEND_URL` | Where the consent page is                                             |

With `docker-compose.prod.yml`, set `MCP_ENABLED=true` in `.env`; the addresses come from `PUBLIC_URL`,
which must be `https`. The migration `add_mcp_connections` only adds tables and is applied before the API
starts, whether MCP is on or not.

**Changing `APP_API_URL` ends every access token**, since tokens are for one address, and apps have to be
given the new one.

## Reverse proxy

These have to reach the API:

- `/api/*`
- `/.well-known/oauth-*`, at the root of the API's origin. The bundled Caddyfile does this. Without it,
  a single-page app's fallback answers with HTML and apps can't sign in.

Keep the original `Host` header (or send `X-Forwarded-Host` with `TRUST_PROXY` set): a request for any
other host is refused. Don't buffer or cache `/api/v1/mcp`. The proxy's timeout should be longer than
`MCP_REQUEST_TIMEOUT_MS`.

## Limits

- 120 requests a minute per connection, and 600 per IP address. The counts are kept per API instance.
- Request bodies up to 100 KB.
- Apps nobody has connected for 30 days are forgotten.

## Health and logs

`GET /api/v1/health/mcp` answers `up` or `disabled`. It is apart from `/health`, so a monitor can tell
the two. The MCP server uses the same database, which `/health` checks.

Each tool call is one log line, `MCP tool call`, with the tool, outcome, duration, connection, user,
vehicle and request id. Arguments, answers and tokens are never logged. Refused tokens, missing scopes,
rate limits, reused codes and new or removed connections are logged too.

## Turning it off

Set `MCP_ENABLED=false` and restart. The endpoints answer 404, the rest of AutoMate is unaffected, and
people can still remove connections, which would work again if MCP is turned back on.
