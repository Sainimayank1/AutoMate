# MCP server: overview

AutoMate can be used by AI apps and by your own scripts through the
[Model Context Protocol](https://modelcontextprotocol.io) (MCP). An app such as Claude can then answer
"when is my next service due?" from your records, and, if you allow it, log a fill-up for you.

It is off by default. Turn it on with `MCP_ENABLED=true` ([deployment](deployment.md)); each person
then chooses what each app may do ([authentication](authentication.md)).

| Page                                                | For                                              |
| --------------------------------------------------- | ------------------------------------------------ |
| [Architecture](architecture.md)                     | How it fits the API, and the decisions behind it |
| [Authentication](authentication.md)                 | Connecting apps, tokens, service credentials     |
| [Authorization](authorization.md)                   | Permissions, vehicle roles, what needs a yes     |
| [Tools](available-tools.md)                         | Every tool, and the shape of answers             |
| [Resources](resources.md) and [prompts](prompts.md) | Read-only context and ready-made requests        |
| [Connecting Claude](claude-desktop-setup.md)        | Claude Desktop, claude.ai and Claude Code        |
| [TypeScript client](typescript-client-example.md)   | A script that reads and writes                   |
| [Internal assistant](internal-ai-integration.md)    | Using the same tools from inside the API         |
| [Deployment](deployment.md)                         | Settings, reverse proxy, health                  |
| [Security](security.md)                             | What was reviewed, and what remains a risk       |
| [Troubleshooting](troubleshooting.md)               | Common errors                                    |

## Not built

- **Accepting** an invitation or an ownership transfer: that is done in AutoMate. Apps can send and
  withdraw both.
- **Uploading document files.** Apps can open and delete them.
- **Live OBD data and sensor history.** AutoMate reads the car in the browser and stores scans, so
  tools see saved scans (codes, freeze frame, counters) and nothing live.
- **Limiting an app to some of your vehicles.** A connection covers every vehicle you can use.
- **stdio.** The server speaks Streamable HTTP only, also in development.
- **Client ID Metadata Documents.** Apps register themselves (dynamic client registration).
- **Choosing fields** in answers. Lists are paged instead.
