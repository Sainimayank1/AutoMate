# MCP server: troubleshooting

| What you see                                                | Why, and what to do                                                                                                                       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 404 on `/api/v1/mcp`                                        | `MCP_ENABLED` isn't `true`. `GET /api/v1/health/mcp` says which.                                                                          |
| The API won't start: "needs the API's public https address" | In production, set `APP_API_URL` (or `PUBLIC_URL` with Docker) to an `https` address.                                                     |
| The app can't find how to sign in, or gets HTML             | `/.well-known/oauth-*` doesn't reach the API. See [reverse proxy](deployment.md#reverse-proxy).                                           |
| 401 "Connect to AutoMate again"                             | The token expired, the connection was removed, the password was reset, or `APP_API_URL` changed. Connect again.                           |
| 403 "This address isn't the MCP server's"                   | The `Host` header isn't `APP_API_URL`'s. Use that address, and have the proxy keep the header.                                            |
| 403 "This page can't use the MCP server"                    | A browser page from another site called it. Only AutoMate's own origins may; apps outside a browser aren't affected.                      |
| 403 `insufficient_scope`                                    | The connection wasn't given that permission. Disconnect and connect again, ticking it.                                                    |
| A tool isn't listed                                         | Its permission wasn't given.                                                                                                              |
| "Vehicle not found" for a vehicle that exists               | It isn't shared with the person the app acts for, or not any more.                                                                        |
| `FORBIDDEN` on one vehicle only                             | The person's role there doesn't allow it.                                                                                                 |
| `CONFIRMATION_REQUIRED`                                     | The app can't ask a person. Do it in AutoMate.                                                                                            |
| 429                                                         | More than 120 requests a minute from one connection. Wait for `Retry-After`.                                                              |
| "This app isn't registered" on the consent page             | The app's registration was removed after 30 unused days, or its return address changed. Remove the connector in the app and add it again. |

With a request id from an answer (`x-request-id`), find the call in the API's log.
