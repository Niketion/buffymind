# 17 — Troubleshooting

## Goal

Find and fix common problems with deployment, authentication, MCP connection, skill loading, memory operations and hybrid search.

## Prerequisites

- Access to the repository, `server/` folder and Freebuff settings.
- Wrangler authenticated for server-side checks.

## Steps

1. Identify the layer: Cloudflare deploy, D1 schema, authentication, Freebuff Custom MCP, skill, Account Instructions, Workers AI/Vectorize or agent behavior.
2. Run the smallest diagnostic check for that layer.
3. Apply the fix from the table below.
4. Do not repeat deploy, migrations or imports blindly.

## Commands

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

With the CLI variables set (`BUFFYMIND_MCP_URL`, `BUFFYMIND_MCP_TOKEN`, and `BUFFYMIND_MCP_ADMIN_TOKEN` for maintenance commands):

```bash
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs search-memory "PostgreSQL" --mode hybrid
node scripts/buffymind.mjs sync-index --limit 20
```

| Symptom | Cause | Fix |
|---|---|---|
| `404` on `/mcp` | Wrong path or URL | Use `https://<worker>/mcp` |
| `401` with correct token | Header format or missing `MCP_TOKEN` secret | Use `Authorization: Bearer <token>`; set secret with `wrangler secret put MCP_TOKEN` |
| `405` on GET/DELETE | Stateless handler | Use POST only |
| `no such table` | Remote migrations missing | `npx wrangler d1 migrations apply buffymind-db --remote` |
| `no such table: observations_fts` | Migration 0002 not applied | Apply `0002_hybrid_search.sql`; then check `index-status` and run `sync-index` |
| `no such column: schema_version` or `no such table: index_meta` | Migration 0003 not applied | Apply `0003_hardening.sql` |
| `Tool sync_index not found` / `index_status` missing for an agent | Maintenance tools are hidden from the ordinary token by design | Use `MCP_ADMIN_TOKEN` / `BUFFYMIND_MCP_ADMIN_TOKEN` from the CLI; leave them hidden from AI agents |
| `Rebuild rate limited` | Rebuild cooldown still active (`REBUILD_COOLDOWN_MS`) | Wait for the reported seconds or use normal `sync-index` batches (cron also continues) |
| `exhaustedUpserts` or `exhaustedDeletes` > 0 | Jobs reached `SYNC_MAX_ATTEMPTS` | Read `lastError`, fix the cause, then `sync-index --retry-exhausted` (or rebuild) |
| Cron does not seem to run | Trigger missing/not propagated or semantic disabled | Check `triggers.crons` in `wrangler.jsonc`, wait up to 15 minutes after deploy, check Cron Events in dashboard; `scheduled()` returns immediately when semantic search is disabled |
| `pendingUpserts` stays > 0 | No writes recently and no cron/trigger, Workers AI/Vectorize unavailable, or leases still active | Check `oldestPendingAgeSeconds`, bindings, `lastError`; run `sync-index`; leases expire after 60 s |
| Tools missing in Freebuff | Custom MCP disabled, wrong URL/token or server name | Check name `personal-memory`, URL and header; enable it |
| `search_memory` missing in Freebuff | Worker not updated or MCP client did not refresh tools | Deploy the updated Worker and reload/reconnect the Custom MCP |
| Skill not loaded | Skill disabled or description changed | Enable skill, restore description from `freebuff/skills/personal-memory/SKILL.md` |
| Agent still uses only `search_nodes` | Skill/Account Instructions in the account are old | Update skill and Account Instructions from `freebuff/` (repository changes do not alter the active account) |
| Hybrid returns `fallback: true` | Workers AI or Vectorize unavailable/disabled | Check `AI`/`VECTORIZE` bindings, `SEMANTIC_SEARCH_ENABLED`, `index-status`; keyword results still valid |
| `Semantic search unavailable` in explicit semantic mode | Embeddings or Vectorize failed/timed out | Use `mode: "hybrid"` or `"keyword"`; check `index-status` `lastError` and Cloudflare quotas |
| Semantic results empty but keyword works | Pending backfill or no indexed vectors | Run `index-status`; run `sync-index` in batches; check `indexed` vs `observations` |
| `Vectorize` error about dimensions | Index created with wrong dimensions | Index must use `--dimensions=1024 --metric=cosine` (or match `EMBEDDING_DIMENSIONS`) |
| `index_status` shows `enabled: false` | Bindings missing or feature flag disabled | Add bindings and remove `SEMANTIC_SEARCH_ENABLED=false`; redeploy |
| `index_status` shows `state: "degraded"` | Exhausted queue rows or incompatible vectors (model/schema change pending) | Check `exhausted*`, `incompatibleVectors`, `lastError`; fix cause then `sync-index --retry-exhausted` or rebuild |
| `retryingUpserts` increases | Workers AI quota/error or Vectorize failure | Read `lastError`; wait for exponential backoff with jitter; check Cloudflare dashboard quotas and Vectorize dimensions/name |
| Semantic results missing right after a write | Vectorize is eventually consistent; background sync may still be pending | Check `index_status`: `indexed`/`pendingUpserts`/`pendingVisibility`; keyword search and hybrid fallback work immediately |
| Account Instructions missing | PUT not done or over limit | GET current state; apply `freebuff/account-instructions.md` (max 16,000 chars) |
| Protocol/host error | Custom domain not allowed by handler | Use `workers.dev` URL or add `allowedHostnames` |
| Entity not created | Name already exists in scope | Use `add_observations` or another scope |
| Relation not created | Entity missing or duplicate relation | Create entities first in the same scope |
| `skippedLines > 0` on import | Invalid JSONL lines | Fix lines; use `examples/memory.example.jsonl` as template |
| Imported data not in semantic results | Vector backfill queue still pending | Run `sync-index` in batches until `pendingUpserts` is 0 |
| Memory shared wrongly between devices | Different accounts or instances | Use the same Freebuff account and URL; remove old local memory servers |

## Expected result

- Each check gives a clear answer about the failing layer.
- The fix resolves the symptom without changing unrelated configuration.
- No token is printed or saved in logs or files.

## Common errors

- Running Wrangler outside `server/`: `Missing entry-point`.
- Using a custom domain without `allowedHostnames`: host validation error.
- Rotating `MCP_TOKEN` without updating Freebuff: all calls return `401`.
- Importing with `replace` on the wrong scope: restore backup.
- Deleting the Vectorize index without running `sync-index --rebuild` afterwards: semantic search stays empty while keyword still works.
- Trying a full D1 SQL export with FTS5 virtual tables: Cloudflare D1 export does not support virtual tables; use JSONL exports or follow the note in `docs/architecture/hybrid-search.md`.

## Rollback

Each fix is reversible:

- Secret change: set a new token and update Freebuff.
- Migration: apply a corrective migration; restore data from export if needed. Migration 0003 is additive; migration 0002 tables/triggers can be removed as shown in guide 05.
- Semantic search problem: set `SEMANTIC_SEARCH_ENABLED="false"` or remove bindings; keyword search continues.
- Skill/instructions: restore previous text saved in Settings or backup.
- Custom MCP: remove or disable it in Freebuff.

Full reference: `docs/troubleshooting/TROUBLESHOOTING.md`.
