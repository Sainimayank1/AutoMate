# MCP server: security review

Reviewed while building it. Tests named here are in `apps/api/test`.

| Risk                                  | What stops it                                                                                                                                 | Tested in           |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| No or stolen sign-in                  | Every request needs a token for this address; 1-hour life; the connection is looked up each time                                              | `mcp-auth`          |
| Web token used on MCP, or the reverse | Different audiences                                                                                                                           | `mcp-auth`          |
| Copied code or refresh token          | PKCE, single use, rotation; reuse ends the connection                                                                                         | `mcp-auth`          |
| Sending the code elsewhere            | Exact redirect match (any port only on localhost), no `javascript:` or plain `http`, `iss` in the answer                                      | `mcp-auth`          |
| Consent given by accident or trickery | Signed-in page that can't be framed, a click needed, the return address shown, changing records unticked                                      | web tests           |
| Another person's vehicle or record    | The REST routes' own access rules on every call; the user comes only from the token                                                           | `mcp-tools`         |
| Text in records giving the AI orders  | It can't gain rights: scopes and roles are checked in the API. Deletes, sharing and transfers ask a person. Apps are told record text is data | `mcp-tools`         |
| Moving a "yes" to another record      | Signed state tied to connection, tool and arguments                                                                                           | `mcp-tools`         |
| DNS rebinding, other websites         | `Host` and `Origin` are checked; no cookies are used, so CSRF has nothing to ride on                                                          | `mcp-auth`          |
| Floods                                | Limits per connection and per IP, body limit, timeout, pages of at most 100                                                                   | `mcp-auth`          |
| Leaks in errors and answers           | The REST API's safe errors; file links, emails and author ids removed                                                                         | `mcp-tools`         |
| Secrets in the database or logs       | Only hashes are stored; no tokens, arguments or answers are logged                                                                            | by reading the code |
| SQL, shell, files, other addresses    | No tool offers any. Trips that would call the routing service are refused                                                                     | `mcp-tools`         |

## Remaining risks

- **An app you allow sees what you allow.** Its maker's terms cover what it reads, not AutoMate's.
- **Prompt injection can misuse rights already given.** Someone who shares a vehicle with you could put
  instructions in a note. An app with write permission might follow them and add or change records.
  Leave writing off where you don't need it.
- **The server can't prove a person confirmed** a delete, an invitation or a transfer, only that the app
  says so.
- **A document link opens for anyone who has it** for 5 minutes, and the AI app sees it. That is its own
  permission, unticked on the consent page.
- **The app sees a transfer's one-time code.** Alone it takes nothing: the new owner must also be signed
  in with the address the vehicle was offered to.
- **Anyone can register an app** (20 a minute per IP), as MCP expects. A registration alone gives
  nothing, and unused ones are removed.
- **A timed-out call may still finish** in the background. The answer says so for writes.
- **Rate limits are per instance**, like the rest of the API's.
- **A service credential is as strong as its secret.** It works until it expires or is removed.

No outside penetration test has been done.
