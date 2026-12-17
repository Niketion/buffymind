# 08 — Register the Custom MCP in Freebuff

## Goal

Connect Freebuff to the BuffyMind endpoint as a remote Custom MCP named `personal-memory`.

## Prerequisites

- Deployed Worker (guide 07) with a working `/mcp` URL.
- `MCP_TOKEN` token from the password manager.
- Freebuff Desktop or web with the account to use.

## Steps

1. Open Freebuff and the MCP server / Connectors settings.
2. Add a **Custom MCP** of type remote/HTTP.
3. Set the exact name `personal-memory`.
4. Set the URL `https://<your-worker>.<your-subdomain>.workers.dev/mcp`.
5. Add the header `Authorization: Bearer <MCP_TOKEN>` (real value only in the Freebuff UI, never in committed files).
6. Save and enable the server.
7. If Freebuff asks to import a JSON configuration, use `freebuff/mcp.example.json` and replace the placeholders.
8. Check that the server tools include `search_nodes`, `open_nodes`, `create_entities`, `add_observations` and the other BuffyMind tools.

## Commands

No mandatory command. Example JSON configuration (placeholders, no real secret):

```json
{
  "mcpServers": {
    "personal-memory": {
      "type": "http",
      "url": "https://buffymind.<your-subdomain>.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_TOKEN>"
      }
    }
  }
}
```

## Expected result

- The server `personal-memory` is listed and enabled in Freebuff.
- BuffyMind tools are visible through the Freebuff MCP gateway.
- Requests without a token or with a wrong token are rejected (`401`).

## Common errors

- Server name different from `personal-memory`: the skill and Account Instructions look for this name.
- URL without `/mcp`: response `404`.
- Missing header or wrong token: response `401`.
- Server registered but disabled: enable it.
- Token pasted with spaces: remove them.

## Rollback

Remove or disable the Custom MCP `personal-memory` in Freebuff settings. This deletes no data and no Worker, and does not change the skill or Account Instructions.
