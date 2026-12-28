# MCP server: authentication

Every MCP request carries an access token. There are two ways to get one.

## Apps people use: OAuth

1. The app calls `/api/v1/mcp` and gets a 401 that names
   `/.well-known/oauth-protected-resource/api/v1/mcp`.
2. From there it finds `/.well-known/oauth-authorization-server`, registers itself, and opens
   `/connect-app` on the web app in a browser.
3. The person signs in as usual and sees the app's name, the address it returns to and what it asks
   for. Permissions to change records, and to open document files, start unticked, because apps ask for
   everything there is.
4. The app gets a one-time code, exchanges it with its PKCE verifier, and has an access token and a
   refresh token.

| Endpoint                      | What                                                        |
| ----------------------------- | ----------------------------------------------------------- |
| `POST /api/v1/oauth/register` | Dynamic client registration (RFC 7591), public clients only |
| `/connect-app` (web app)      | The authorization page                                      |
| `POST /api/v1/oauth/token`    | `authorization_code`, `refresh_token`, `client_credentials` |
| `POST /api/v1/oauth/revoke`   | Ends the connection (RFC 7009)                              |

- PKCE with S256 is required. A code lasts a minute and works once; used twice, it ends the connection
  it made.
- Redirect addresses must be `https`, `http` on localhost (any port), or the link schemes of Cursor and
  VS Code. They must match what the app registered.
- An app's name is its own claim. The return address is what identifies it.

## Scripts and servers: service credentials

Settings → Connected apps → **Create credential** makes a client ID and secret for something that can't
sign in. It has a name, chosen permissions and an expiry (at most a year). It acts as the person who
made it, on the vehicles that person can use. The secret is shown once and stored as a hash. To rotate
one, make a new credential, switch over and remove the old.

```bash
curl -X POST https://automate.example.com/api/v1/oauth/token \
  -u "$AUTOMATE_CLIENT_ID:$AUTOMATE_CLIENT_SECRET" \
  -d grant_type=client_credentials
```

## Tokens

| Token          | Lasts                         | Kept as                                            |
| -------------- | ----------------------------- | -------------------------------------------------- |
| Access         | 1 hour                        | Not stored: a signed JWT, for the MCP address only |
| Refresh        | 30 days from its last use     | SHA-256 hash; replaced on every use                |
| Service secret | Until the credential's expiry | SHA-256 hash                                       |

- Every request looks up the token's connection, so removing it works at once, not when the token
  expires.
- An old refresh token coming back means it was copied, so the connection ends.
- MCP tokens don't work on the REST API, and the web app's tokens don't work on the MCP server.
- Resetting a forgotten password removes all connections. Changing a known password, and signing out
  everywhere, don't: remove apps in Settings.

## Seeing and removing access

Settings → Connected apps lists each app and credential with its permissions and when it was last used,
and removes it. This keeps working when `MCP_ENABLED` is off.
