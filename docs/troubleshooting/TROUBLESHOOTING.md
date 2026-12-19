# Troubleshooting

Use the table below to diagnose common HTTP, Cloudflare, indexing, policy, and Freebuff issues in BuffyMind v1.2.1.

## Symptom table

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `404 Not found` on `/mcp` | Wrong URL or trailing slash | Use `https://<worker>/mcp` (exact lowercase path, no trailing slash). |
| `404 Not found` on `GET /identity` | Called with `MCP_TOKEN` instead of `MCP_ADMIN_TOKEN` | Use `MCP_ADMIN_TOKEN`. Member tokens receive `404` by design. |
| `401 {"error":"unauthorized"}` | Missing/wrong Bearer token or `MCP_TOKEN` unset | Send `Authorization: Bearer <token>` without extra whitespace; check `npx wrangler secret list`. |
| `405 Method not allowed` | `GET`/`DELETE` on `/mcp` or non-`GET` on `/identity` | Use `POST /mcp` (stateless handler) and `GET /identity`. |
| `no such table: entities` | Migration `0001_init.sql` not applied | Run `npx wrangler d1 migrations apply buffymind-db --remote`. |
| `no such table: observations_fts` or `vector_outbox` | Migration `0002_hybrid_search.sql` not applied | Apply remote migrations (`0001` through `0006`). |
| `no such column: schema_version` or `no such table: index_meta` | Migration `0003_hardening.sql` not applied | Apply remote migrations (`0001` through `0006`). |
| `no such table: vector_tombstones` | Migration `0004_vector_tombstones.sql` not applied | Apply remote migrations (`0001` through `0006`). |
| Invalid `database_id` | Placeholder left in `server/wrangler.jsonc` | Copy the UUID from `npx wrangler d1 list` into `server/wrangler.jsonc`. |
| MCP tools missing in Freebuff | Custom MCP not registered, disabled, or wrong token | Verify connector name `personal-memory`, `/mcp` URL, Bearer header, and enabled toggle; confirm `get_memory_policy` appears. |
| `index_status` / `sync_index` not found | Called with `MCP_TOKEN` | Use `MCP_ADMIN_TOKEN` via CLI (`BUFFYMIND_MCP_ADMIN_TOKEN`). |
| `Rebuild rate limited` | Atomic `REBUILD_COOLDOWN_MS` (default 10 min) active | Wait for `retryAfterSeconds` or drain queues with normal `sync-index --limit 20` batches. |
| `state: "degraded"` in `index_status` | Exhausted jobs or incompatible vectors (model/dim/schema mismatch) | Inspect `lastError` and counts; run `sync-index --retry-exhausted` or `sync-index --rebuild`. |
| `pendingTombstones > 0` | Recent Vectorize timeout awaiting double `getByIds` confirmation | Let the Cron Trigger run (or run `sync-index`); tombstones clear after 2 absence confirmations once settled or past the visibility window. |
| Semantic results lag after write | Normal Vectorize eventual consistency (90 to 180 s) | Check `pendingVisibility` and `pendingUpserts`; keyword and hybrid fallback return new facts immediately. |
| Hybrid returns `fallback: true` | `AI`/`VECTORIZE` bindings missing, `SEMANTIC_SEARCH_ENABLED="false"`, or transient error | Check bindings, `vars`, and `index_status.lastError`; keyword results remain valid. |
| `Semantic search unavailable` in `semantic` mode | Workers AI or Vectorize error/timeout or semantic disabled | Use `mode: "hybrid"` or `"keyword"`; check Cloudflare quotas and `index_status.lastError`. |
| Vectorize dimension error | Index created with wrong dimensions or metric | Delete and recreate with `--dimensions=1024 --metric=cosine`, then run `sync-index --rebuild`. |
| Cron not draining queues | Trigger missing, still propagating (up to 15 min), or semantic disabled | Verify `triggers.crons` (`*/5 * * * *`) and check Cloudflare dashboard cron events. |
| Host rejected by MCP handler | Custom domain not in `allowedHostnames` | Use `*.workers.dev` or add `allowedHostnames` to `createMcpHandler` in `server/src/index.ts`. |
| `create_entities` skips items | Entity name already exists in target scope | Use `add_observations` or target a different scope. |
| `import_memory` reports `skippedLines > 0` | Merge mode skipped invalid JSON, invalid or oversized records/field types, or dangling relations | Validate lines against [JSONL Format Reference](../reference/jsonl-format.md) and re-import corrected lines with `merge`. |
| `import_memory` replace rejected (`Invalid JSONL`, `empty JSONL payload`, dangling relation) | Replace mode validates the full payload before mutation | Fix the reported line/field or use `merge` for tolerant partial imports. Existing memory was not changed. See [JSONL Format Reference](../reference/jsonl-format.md#import-rules). |
| `buffymind.mdc` missing in Import setup | File missing, invalid frontmatter, or Freebuff import format change | Run `node scripts/setup-bootstrap.mjs status` then `apply`, confirm `alwaysApply: true`, and click **Scan again**. Never rename the file. If Cursor rules are no longer listed, see the fallback in [Bootstrap and Lifecycle](../guides/bootstrap-and-lifecycle.md#fallback-if-freebuff-changes-cursor-rule-import). |
| `get_memory_policy` not called at chat start | Connector disabled/missing, rule not imported, or model ignored instruction | Verify the `personal-memory` connector and one-time import, then test in a new chat. Instruction following is probabilistic. |
| `get_memory_policy` returns `enabled: false` | `MEMORY_POLICY_ENABLED` set to `false`, `0`, `off`, or `no` | Intentional behavioral opt-out. Set `"true"` or remove the variable and redeploy to reactivate; no bootstrap reimport is needed. |
| `get_memory_policy` missing, fails, or returns incompatible data | Wrong connector URL/token, or older Worker without `contract` | Check connector settings and deploy current v1.2.1 Worker code, then start a new chat. Skipping memory is the expected fail-closed behavior. |
| `MEMORY_POLICY_ENABLED="false"` does not block tools or data | Expected behavior | It is a behavioral opt-out, not an authorization boundary. For access control, disable/remove the connector, rotate/delete `MCP_TOKEN`, or remove the Worker. |
| Disabling the optional skill did not deactivate memory | Imported bootstrap rule is still active | Also disable/remove the `personal-memory` connector or set `MEMORY_POLICY_ENABLED="false"`. See [Uninstall](../guides/uninstall.md). |
| Import setup shows conflict or already imported | Same source was already imported or its text changed | Keep the existing import. Do not rename the file or create a duplicate source. Policy updates arrive through `get_memory_policy`. |
| Legacy BuffyMind account instructions interfere | Existing account has older instructions from a prior version | Back up privately and resolve through official Freebuff UI controls or support. See [Legacy migration](../guides/bootstrap-and-lifecycle.md#legacy-migration-existing-installations-only). |
| Unrelated `buffymind.mdc`, symlink, junction, or unreadable path | Existing non-managed file or unsafe path at `~/.cursor/rules/buffymind.mdc` | `setup-bootstrap.mjs` refuses to touch it. Review or move the existing path manually before running `apply`. |
| D1 SQL export fails | Cloudflare D1 SQL export does not support FTS5 virtual tables | Use `node scripts/buffymind.mjs export-all ../buffymind-backups/` ([Import and Export](../guides/import-and-export.md)). |

## Diagnostic commands

### Cloudflare state (run from `server/`)

```bash
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 list
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT scope, COUNT(*) AS n FROM entities GROUP BY scope"
npx wrangler vectorize info buffymind-memory
```

### Local bootstrap and admin checks (run from repository root)

```bash
node scripts/setup-bootstrap.mjs status
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --retry-exhausted
node scripts/buffymind.mjs search-memory "relational database preference" --mode hybrid
```

### Endpoint identity and MCP initialize probe

macOS and Linux (set `BUFFYMIND_MCP_URL`, `BUFFYMIND_MCP_TOKEN`, and `BUFFYMIND_MCP_ADMIN_TOKEN` in your shell first):

```bash
curl -i -H "Authorization: Bearer $BUFFYMIND_MCP_ADMIN_TOKEN" "https://<your-worker>.workers.dev/identity"

curl -i -X POST "$BUFFYMIND_MCP_URL" \
  -H "Authorization: Bearer $BUFFYMIND_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

Windows PowerShell:

```powershell
Invoke-RestMethod -Uri "https://<your-worker>.workers.dev/identity" -Headers @{ Authorization = "Bearer $env:BUFFYMIND_MCP_ADMIN_TOKEN" }

$body = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"powershell","version":"1.0"}}}'
Invoke-WebRequest -Method Post -Uri $env:BUFFYMIND_MCP_URL -Headers @{ Authorization = "Bearer $env:BUFFYMIND_MCP_TOKEN"; "Content-Type" = "application/json"; Accept = "application/json, text/event-stream" } -Body $body
```

HTTP `200` confirms authentication and MCP transport; HTTP `401` indicates a token or secret mismatch.
