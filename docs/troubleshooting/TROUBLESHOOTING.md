# Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `404 Not found` on `/mcp` | Wrong URL or different path | Use exactly `https://<worker>/mcp` (lowercase, no trailing slash) |
| `401 {"error":"unauthorized"}` with the right token | Missing header or wrong format | Use `Authorization: Bearer <token>` |
| `401` right after setting the token | Secret `MCP_TOKEN` not set or old deploy | Run `npx wrangler secret put MCP_TOKEN` and redeploy |
| `405` on GET or DELETE `/mcp` | Stateless handler | Use POST only; GET and DELETE are not supported |
| D1 error `no such table` | Migrations not applied to the remote database | `npx wrangler d1 migrations apply buffymind-db --remote` |
| D1 error `no such table: observations_fts` or `vector_outbox` | Migration `0002_hybrid_search.sql` not applied | Apply migrations; then `index-status` and `sync-index` |
| `database_id` not valid | `wrangler.jsonc` not updated | Copy the ID from `npx wrangler d1 list` |
| MCP tools not visible in Freebuff | Custom MCP not registered, disabled or wrong token | Check name `personal-memory`, URL and header; enable the server |
| `search_memory` missing | Worker still runs the old version or MCP client cached tools | Deploy updated `server/` code; reconnect/refresh the Custom MCP |
| `index_status` / `sync_index` missing | These administrative tools are hidden from the ordinary `MCP_TOKEN` by design | Use `MCP_ADMIN_TOKEN` from the CLI; do not expose them to AI agents |
| D1 error `no such column: schema_version` / `no such table: index_meta` | Migration `0003_hardening.sql` not applied | Apply migrations |
| `Rebuild rate limited` | `REBUILD_COOLDOWN_MS` cooldown active for this scope | Wait or use normal `sync-index` batches; cron continues processing |
| `exhaustedUpserts` / `exhaustedDeletes` > 0 | Jobs reached `SYNC_MAX_ATTEMPTS`, kept in D1 | Fix cause from `lastError`, then `sync-index --retry-exhausted` |
| `state: "degraded"` in `index_status` | Exhausted jobs or incompatible model/schema vectors | Inspect counts and `lastError`; retry exhausted jobs or rebuild the index |
| Semantic results lag after write | Vectorize eventual consistency and/or pending background batch | Check `pendingVisibility`, `pendingUpserts`, `indexed`; keyword/hybrid fallback are immediate |
| Cron not draining queue | Missing/not propagated trigger, semantic disabled, or persistent AI/Vectorize failure | Check `triggers.crons`, wait up to 15 min, inspect `lastError` and Cloudflare dashboard |
| Freebuff shows a protocol error | Host or Origin rejected by the handler | Use the `workers.dev` URL or add `allowedHostnames` for a custom domain |
| `create_entities` creates nothing | Name already exists in the scope | Use `add_observations` or another scope |
| `create_relations` creates nothing | Missing entities or duplicate relation | Create entities in the same scope first |
| `add_observations` returns an empty list | Entity does not exist or observation already present | Check with `open_nodes`; duplicates are ignored |
| `import_memory` returns `skippedLines > 0` | Non-JSON lines or missing fields | Fix the JSONL; use `examples/memory.example.jsonl` as reference |
| Import cleared unexpected data | `mode: "replace"` used on the wrong scope | Restore from the backup export; use `merge` by default |
| Hybrid search returns `fallback: true` | Workers AI/Vectorize unavailable, timed out or disabled | Check bindings and `SEMANTIC_SEARCH_ENABLED`; keyword results remain valid; inspect `index_status` |
| `Semantic search unavailable` in semantic mode | Embedding or Vectorize call failed/timed out | Use `hybrid` or `keyword`; check `lastError` in `index_status` and Cloudflare quotas |
| Semantic results empty | Backfill pending, vectors not yet visible, or vectors missing | `index_status`: compare `indexed`, `pendingVisibility`, `pendingUpserts` with `observations`; wait for cron or run `sync_index` in batches; check index dimensions/name |
| `index_status` shows `enabled: false` | `AI`/`VECTORIZE` bindings missing or feature flag off | Add bindings and set `SEMANTIC_SEARCH_ENABLED` to `"true"` or remove it; redeploy |
| `retryingUpserts` grows | Workers AI quota exceeded, Vectorize error, timeout | Wait for exponential backoff; check Cloudflare dashboard usage and `lastError`; adjust batch/limit |
| Vectorize dimension error | Index created with wrong dimensions or metric | Recreate with `--dimensions=1024 --metric=cosine` and run `sync-index --rebuild` |
| Data imported but missing from semantic search | Vector queue pending after large import | Run `sync-index` until `pendingUpserts` is 0 |
| Skill not loaded at chat start | Skill disabled, different description or missing Account Instructions | Enable the skill, check description/instructions, check Account Instructions |
| Agent does not use `search_memory` | Account skill/instructions are still the old version | Update them from `freebuff/` (repository changes do not modify the active account) |
| Account Instructions missing | PUT/POST not executed or text over 16,000 characters | Check with GET; shorten the text or apply `freebuff/account-instructions.md` |
| Token compromised | Token shared or saved in a file | Rotate `MCP_TOKEN` with `wrangler secret put`, update Freebuff and scripts |
| Memory not shared between devices | Devices use different instances or accounts | Check the same Freebuff account and the same Custom MCP URL |
| D1 SQL export fails | Database contains FTS5 virtual tables | Use BuffyMind JSONL `export_memory` backups; see `docs/architecture/hybrid-search.md` |

## Useful diagnostic commands

```bash
cd server
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 list
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT scope, COUNT(*) AS n FROM entities GROUP BY scope"
npx wrangler vectorize info buffymind-memory
```

With the CLI environment variables set (`BUFFYMIND_MCP_TOKEN`, plus `BUFFYMIND_MCP_ADMIN_TOKEN` for maintenance):

```bash
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --retry-exhausted
node scripts/buffymind.mjs search-memory "query in linguaggio naturale" --mode hybrid
```

The Worker writes no application logs (`observability` is disabled) and never prints the token or memory content. For HTTP diagnosis use a client with `curl` and pass the token through an environment variable, not in shell history.

```bash
curl -i -X POST "$BUFFYMIND_MCP_URL" \
  -H "Authorization: Bearer $BUFFYMIND_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

A `200` response with a JSON-RPC object or SSE confirms authentication and transport. `401` means token or secret problem.
