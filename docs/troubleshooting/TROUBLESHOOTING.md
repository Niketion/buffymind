# Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `404 Not found` on `/mcp` | Wrong URL or different path | Use exactly `https://<worker>/mcp` (lowercase, no trailing slash) |
| `401 {"error":"unauthorized"}` with the right token | Missing header or wrong format | Use `Authorization: Bearer <token>` |
| `401` right after setting the token | Secret `MCP_TOKEN` not set or old deploy | Run `npx wrangler secret put MCP_TOKEN` and redeploy |
| `405` on GET or DELETE `/mcp` | Stateless handler | Use POST only; GET and DELETE are not supported |
| D1 error `no such table` | Migrations not applied to the remote database | `npx wrangler d1 migrations apply buffymind-db --remote` |
| `database_id` not valid | `wrangler.jsonc` not updated | Copy the ID from `npx wrangler d1 list` |
| MCP tools not visible in Freebuff | Custom MCP not registered, disabled or wrong token | Check name `personal-memory`, URL and header; enable the server |
| Freebuff shows a protocol error | Host or Origin rejected by the handler | Use the `workers.dev` URL or add `allowedHostnames` for a custom domain |
| `create_entities` creates nothing | Name already exists in the scope | Use `add_observations` or another scope |
| `create_relations` creates nothing | Missing entities or duplicate relation | Create entities in the same scope first |
| `add_observations` returns an empty list | Entity does not exist or observation already present | Check with `open_nodes`; duplicates are ignored |
| `import_memory` returns `skippedLines > 0` | Non-JSON lines or missing fields | Fix the JSONL; use `examples/memory.example.jsonl` as reference |
| Import cleared unexpected data | `mode: "replace"` used on the wrong scope | Restore from the backup export; use `merge` by default |
| Skill not loaded at chat start | Skill disabled, different description or missing Account Instructions | Enable the skill, check description/instructions, check Account Instructions |
| Account Instructions missing | PUT/POST not executed or text over 16,000 characters | Check with GET; shorten the text or apply `freebuff/account-instructions.md` |
| Token compromised | Token shared or saved in a file | Rotate `MCP_TOKEN` with `wrangler secret put`, update Freebuff and scripts |
| Memory not shared between devices | Devices use different instances or accounts | Check the same Freebuff account and the same Custom MCP URL |

## Useful diagnostic commands

```bash
cd server
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 list
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT scope, COUNT(*) AS n FROM entities GROUP BY scope"
```

The Worker writes no application logs (`observability` is disabled) and never prints the token. For HTTP diagnosis use a client with `curl` and pass the token through an environment variable, not in shell history.

```bash
curl -i -X POST "$BUFFYMIND_MCP_URL" \
  -H "Authorization: Bearer $BUFFYMIND_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

A `200` response with a JSON-RPC object or SSE confirms authentication and transport. `401` means token or secret problem.
