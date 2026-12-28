# Connecting Claude

You need the server address from Settings → Connected apps, such as
`https://automate.example.com/api/v1/mcp`. Menus in Claude can change; look for "connectors".

## Claude Desktop and claude.ai

1. In Claude, open Settings → Connectors and add a custom connector.
2. Paste the server address. Leave the client ID and secret empty: Claude registers itself.
3. Connect. A browser opens AutoMate; sign in, choose what Claude may do and allow it.
4. In a chat, ask "What vehicles do I have in AutoMate?"

Claude reaches connectors from Anthropic's servers, so the address must be public and `https`. A copy
on `localhost` or a home network can't be connected this way.

## Claude Code

It runs on your computer, so a local copy works too:

```bash
claude mcp add --transport http automate http://localhost:3000/api/v1/mcp
```

Then run `/mcp` in Claude Code and sign in.

## Changing or ending access

To change what Claude may do, disconnect it in Claude and connect again. To end access, remove it in
AutoMate under Settings → Connected apps.
