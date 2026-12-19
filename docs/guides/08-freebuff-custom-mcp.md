# 08: Register the Custom MCP in Freebuff

Connect Freebuff to your deployed BuffyMind Worker as a remote Custom MCP named `personal-memory`.

## Steps

1. Open Freebuff **Integrations → Custom** (Desktop) or the MCP servers / connectors settings.
2. Set the name to `personal-memory` (exact match required by the bootstrap rule and optional skill).
3. Set the URL to `https://<your-worker>.<your-subdomain>.workers.dev/mcp`.
4. Add header `Authorization: Bearer <MCP_TOKEN>` (using the member `MCP_TOKEN`, never `MCP_ADMIN_TOKEN`).
5. Save and enable the connector. In Desktop, approve it and allow the memory tools.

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

Confirm that the 13 ordinary BuffyMind tools appear or are callable, including `get_memory_policy`, `search_memory`, `search_nodes`, `open_nodes`, `read_graph`, `create_entities`, `add_observations`, `create_relations`, `delete_*`, `export_memory`, and `import_memory`. `index_status` and `sync_index` should not appear for the member token.

`get_memory_policy` works without Workers AI, Vectorize, or D1 access. It returns the current policy version and the `enabled` flag. `MEMORY_POLICY_ENABLED="false"` on the Worker makes it return `enabled: false` so clients skip memory operations without reimporting the bootstrap.

Common mistakes:

- Missing `/mcp` suffix returns `404`.
- Wrong or whitespace-padded token returns `401`.
- Renaming the connector away from `personal-memory` breaks bootstrap and policy discovery.
- Disabled connector: the agent skips all BuffyMind memory operations, continues normally, does not retry, and does not use other memory servers.

To deactivate or functionally uninstall BuffyMind, disable or delete the `personal-memory` connector in Freebuff, disable the optional skill, and run `node scripts/setup-bootstrap.mjs remove` if you also want to remove the local managed rule. Your Worker and D1 data are unaffected, and imported account instructions become functionally inactive. To reactivate, re-enable the connector and optional skill; no bootstrap reimport is needed. See [Guide 18](18-uninstall.md).
