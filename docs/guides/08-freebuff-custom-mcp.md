# 08: Register the Custom MCP in Freebuff

Connect Freebuff to your deployed BuffyMind Worker as a remote Custom MCP named `personal-memory`.

## Steps

1. Open Freebuff > Settings > MCP Servers / Connectors and add a remote HTTP Custom MCP.
2. Set the name to `personal-memory` (exact match required by the skill and Account Instructions).
3. Set the URL to `https://<your-worker>.<your-subdomain>.workers.dev/mcp`.
4. Add header `Authorization: Bearer <MCP_TOKEN>` (using the member `MCP_TOKEN`, never `MCP_ADMIN_TOKEN`).
5. Save and enable the connector.

If Freebuff accepts JSON import, adapt [freebuff/mcp.example.json](../../freebuff/mcp.example.json):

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

## Verify

Confirm that the 12 ordinary BuffyMind tools (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`, `create_entities`, `add_observations`, `create_relations`, `delete_*`, `export_memory`, `import_memory`) appear in Freebuff. `index_status` and `sync_index` should not appear.

Common mistakes:
- Missing `/mcp` suffix returns `404`.
- Wrong or whitespace-padded token returns `401`.
- Renaming the connector away from `personal-memory` breaks skill/policy discovery.

To disconnect, disable or delete the `personal-memory` connector in Freebuff. Your Worker and D1 data are unaffected.
