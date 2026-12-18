# Troubleshooting

Single troubleshooting reference for BuffyMind v1.1.0.

## Quick diagnosis table

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `404 Not found` on `/mcp` | Wrong URL or trailing slash | Use `https://<worker>/mcp` (exact lowercase path) |
| `404 Not found` on `GET /identity` | Called with `MCP_TOKEN` instead of `MCP_ADMIN_TOKEN` | Use `MCP_ADMIN_TOKEN` (by design, member tokens get `404`) |
| `401 {"error":"unauthorized"}` | Missing/wrong Bearer token or `MCP_TOKEN` unset | Send `Authorization: Bearer <token>`; verify `npx wrangler secret list` |
| `405 Method not allowed` | `GET`/`DELETE` on `/mcp` or non-`GET` on `/identity` | Use `POST /mcp` (stateless handler) and `GET /identity` |
| `no such table: entities` | Migration `0001_init.sql` not applied | Run `npx wrangler d1 migrations apply buffymind-db --remote` |
| `no such table: observations_fts` / `vector_outbox` | Migration `0002_hybrid_search.sql` not applied | Apply remote migrations (`0001` through `0006`) |
| `no such column: schema_version` / `no such table: index_meta` | Migration `0003_hardening.sql` not applied | Apply remote migrations |
| `no such table: vector_tombstones` | Migration `0004_vector_tombstones.sql` not applied | Apply remote migrations |
| Invalid `database_id` | Placeholder left in `server/wrangler.jsonc` | Copy the UUID from `npx wrangler d1 list` |
| MCP tools missing in Freebuff | Custom MCP not registered, disabled, or wrong token | Verify connector name `personal-memory`, URL, Bearer header, and enabled toggle |
| `index_status` / `sync_index` not found | Called with `MCP_TOKEN` | Use `MCP_ADMIN_TOKEN` from the CLI (`BUFFYMIND_MCP_ADMIN_TOKEN`) |
| `Rebuild rate limited` | Atomic `REBUILD_COOLDOWN_MS` (default 10 min) active | Wait for `retryAfterSeconds` or run normal `sync-index --limit 20` batches |
| `state: "degraded"` in `index_status` | Exhausted jobs or incompatible vectors (model/dim/schema mismatch) | Inspect `lastError` and counts; run `sync-index --retry-exhausted` or `--rebuild` |
| `pendingTombstones > 0` | Recent Vectorize timeout awaiting double `getByIds` confirmation | Let cron run (or run `sync-index`); tombstones clear after 2 absence checks once settled or past visibility window |
| Semantic results lag after write | Normal Vectorize eventual consistency (90 to 180 s) | Check `pendingVisibility` and `pendingUpserts`; keyword and hybrid fallback work immediately |
| Hybrid returns `fallback: true` | `AI`/`VECTORIZE` bindings missing, `SEMANTIC_SEARCH_ENABLED="false"`, or transient error | Check bindings, `vars`, and `index_status.lastError`; keyword results remain valid |
| `Semantic search unavailable` in `semantic` mode | Workers AI or Vectorize error/timeout or semantic disabled | Use `mode: "hybrid"` or `"keyword"`; check Cloudflare quotas and `index_status.lastError` |
| Vectorize dimension error | Index created with wrong dimensions or metric | Recreate with `--dimensions=1024 --metric=cosine` and run `sync-index --rebuild` |
| Cron not draining queues | Trigger missing, still propagating (up to 15 min), or semantic disabled | Verify `triggers.crons` (`*/5 * * * *`), check Cloudflare dashboard cron events |
| Host rejected by MCP handler | Custom domain not in `allowedHostnames` | Use `*.workers.dev` or add `allowedHostnames` to `createMcpHandler` in `server/src/index.ts` |
| `create_entities` skips items | Entity name already exists in scope | Use `add_observations` or target another scope |
| `import_memory` reports `skippedLines > 0` | Invalid JSON or missing required fields | Validate against [JSONL format](../reference/jsonl-format.md) and re-import corrected lines with `merge` |
| Skill not loaded at chat start | Skill disabled or missing Account Instructions | Enable `personal-memory` skill and check Account Instructions ([Guides 09](../guides/09-personal-memory-skill.md), [10](../guides/10-account-instructions.md)) |
| D1 SQL export fails | D1 SQL export does not support FTS5 virtual tables | Use `node scripts/buffymind.mjs export-all backups/` ([Guide 14](../guides/14-export-backup.md)) |

## Diagnostic commands

Cloudflare state (run from `server/`):

```bash
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 list
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT scope, COUNT(*) AS n FROM entities GROUP BY scope"
npx wrangler vectorize info buffymind-memory
```

Admin identity and index checks:

```bash
curl -i -H "Authorization: Bearer $BUFFYMIND_MCP_ADMIN_TOKEN" "https://<worker-host>/identity"

node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --retry-exhausted
node scripts/buffymind.mjs search-memory "relational database preference" --mode hybrid
```

Raw MCP initialize probe (pass token via env var, never inline in shell history):

```bash
curl -i -X POST "$BUFFYMIND_MCP_URL" \
  -H "Authorization: Bearer $BUFFYMIND_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

HTTP `200` confirms auth and MCP transport; `401` points to a token or secret mismatch.
