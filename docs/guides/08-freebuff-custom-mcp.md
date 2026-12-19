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

`get_memory_policy` works without Workers AI, Vectorize, or D1 access. It returns `policyId`, `contract`, `version`, `policy`, and `enabled`. The bootstrap accepts it only when `policyId` is `buffymind-memory-policy`, `contract` is `buffymind-memory-policy/v1`, `policy` and `version` are non-empty, and `enabled` is `true`.

`MEMORY_POLICY_ENABLED="false"` on the Worker makes `get_memory_policy` return `enabled: false` so compliant clients skip BuffyMind memory operations without reimporting the bootstrap. This is a behavioral opt-out, not a server-side authorization boundary: the memory tools remain callable with a valid `MCP_TOKEN` and stored data remains accessible. For access control, disable or remove the connector, rotate or revoke tokens, or remove/disable the Worker.

Common mistakes:

- Missing `/mcp` suffix returns `404`.
- Wrong or whitespace-padded token returns `401`.
- Renaming the connector away from `personal-memory` breaks bootstrap and policy discovery.
- Disabled connector: the agent skips all BuffyMind memory operations, continues normally, does not retry, and does not automatically substitute another memory server. Unrelated MCP integrations and explicit user requests remain allowed.

To deactivate or functionally uninstall BuffyMind, disable or delete the `personal-memory` connector in Freebuff, optionally disable the skill, and run `node scripts/setup-bootstrap.mjs remove` if you also want to remove the local managed rule. Disabling the optional skill alone does not deactivate an imported bootstrap. Your Worker and D1 data are unaffected, and imported account instructions become functionally inactive while the connector is unavailable or the policy is disabled. To reactivate, re-enable the connector and optional skill; no bootstrap reimport is needed. See [Guide 18](18-uninstall.md).
