# 19 — Hybrid search setup, migration, backfill and verification

## Goal

Enable, migrate, backfill, monitor, secure and reindex the Hybrid Memory Retrieval Engine (`search_memory`) without losing memories. See [Hybrid Memory Retrieval Engine](../architecture/hybrid-search.md) for the design, consistency model, benchmark and quotas.

## Prerequisites

- BuffyMind Worker working (guides 01–11).
- Node.js **22.19+** (24 LTS recommended) and npm; `npm ci` from `server/`.
- Wrangler authenticated (guide 03) for new installations or migrations.
- Existing installations: recent JSONL exports of every scope (guide 14).
- Cloudflare Workers Free plan account. Workers AI and Vectorize are available on the Free plan with the quotas in section H. Cron Triggers: 5 per account, minimum interval 1 minute.

## A. New installation

1. Create the Vectorize index with 1024 dimensions and cosine metric:

   ```bash
   cd server
   npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
   ```

2. Use `server/wrangler.jsonc.example` as the base for `wrangler.jsonc`: it includes the `DB`, `AI`, `VECTORIZE` bindings, the default Cron Trigger (`*/5 * * * *`) and the optional sync variables. Keep the real `database_id` local and out of Git.
3. Apply all migrations (`0001`–`0006`):

   ```bash
   npx wrangler d1 migrations apply buffymind-db --remote
   ```

4. Deploy (`npm run deploy`) and set the secrets:

   ```bash
   npx wrangler secret put MCP_TOKEN
   npx wrangler secret put MCP_ADMIN_TOKEN
   npx wrangler secret list
   ```

   `MCP_TOKEN` is the ordinary memory token used by Freebuff. `MCP_ADMIN_TOKEN` is a separate token for maintenance (`index_status`, `sync_index`) and the CLI. Without `MCP_ADMIN_TOKEN`, maintenance tools are not exposed unless `ADMIN_TOOLS_ENABLED="true"` is set explicitly.

5. Register the Custom MCP and apply the updated skill and Account Instructions (guides 08–10). The active Freebuff account is not changed by repository updates.
6. No manual backfill is needed for an empty database: writes are indexed automatically (`ctx.waitUntil` after each write, Cron Trigger every 5 minutes for retries).

## B. Existing installation without semantic bindings

You can upgrade safely in keyword-only mode first:

1. Export every scope (`node scripts/buffymind.mjs export-all backup-dir/`, guide 14).
2. Pull the updated repository and run `npm ci && npm run typecheck && npm test && npm run test:workers` in `server/`.
3. Apply pending migrations (`0001`–`0006`; existing installations apply only the migrations not yet applied):

   ```bash
   npx wrangler d1 migrations apply buffymind-db --remote
   ```

4. Deploy the updated Worker (`npm run deploy`). Without `AI`/`VECTORIZE` bindings, `search_memory` works in keyword mode and hybrid mode falls back to keyword with `fallback: true`, `fallbackReason: "semantic_disabled"`. Existing tools keep working. Remove the `triggers` block if you do not want to use a Cron Trigger slot.
5. Set `MCP_ADMIN_TOKEN` if you want CLI maintenance. Update the skill and Account Instructions when you want the agent to use `search_memory` (guides 09–10).

## C. Enable semantic search on an existing installation

1. Export every scope again (guide 14).
2. Create the Vectorize index if missing:

   ```bash
   cd server
   npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
   ```

3. Add the bindings, Cron Trigger and variables to your local `server/wrangler.jsonc` (keep your real `database_id`):

   ```jsonc
   "triggers": { "crons": ["*/5 * * * *"] },
   "vars": {
     "SEMANTIC_SEARCH_ENABLED": "true",
     "SEMANTIC_MIN_SCORE": "0.50",
     "VECTORIZE_VISIBILITY_WINDOW_MS": "180000",
     "SYNC_BATCH_SIZE": "10",
     "CRON_BATCH_SIZE": "10",
     "SYNC_MAX_ATTEMPTS": "8"
   },
   "ai": { "binding": "AI" },
   "vectorize": [{ "binding": "VECTORIZE", "index_name": "buffymind-memory" }]
   ```

4. Deploy (`npm run deploy`), set `MCP_ADMIN_TOKEN` if you have not done so, and apply migration `0003_hardening.sql` if it was not applied yet. Migration 0002 already enqueued existing observations in `vector_outbox`; new writes are queued by triggers.
5. Backfill happens automatically: each write schedules one bounded `waitUntil` batch, and the Cron Trigger drains pending/retrying work every 5 minutes. For a large existing database you can accelerate the backfill with the admin CLI (set the admin token, never the member token):

   ```bash
   export BUFFYMIND_MCP_URL="https://<worker>/mcp"
   export BUFFYMIND_MCP_TOKEN="<member token>"
   export BUFFYMIND_MCP_ADMIN_TOKEN="<admin token>"
   node scripts/buffymind.mjs index-status
   node scripts/buffymind.mjs sync-index --limit 20
   ```

   Repeat `sync-index` until `pendingUpserts` and `pendingDeletes` are `0`. Processing is resumable: each call claims a batch, stores progress in D1, and uses Workers AI/Vectorize only for new work. If a job reaches `SYNC_MAX_ATTEMPTS`, it is not dropped: it appears as `exhaustedUpserts`/`exhaustedDeletes` and can be retried with `sync-index --retry-exhausted` after fixing the cause.
6. Verify with a query in a chat or with the CLI:

   ```bash
   node scripts/buffymind.mjs search-memory "database relazionale del progetto" --scope project --mode hybrid
   ```

## D. Monitoring

- `index_status` (or CLI `index-status` with the admin token) returns counts and timestamps only:
  `model`, `dimensions`, `schemaVersion`, `observations`, `indexed`, `incompatibleVectors`, `pendingVisibility`, `pendingUpserts`, `retryingUpserts`, `exhaustedUpserts`, `pendingDeletes`, `retryingDeletes`, `exhaustedDeletes`, `oldestPendingAgeSeconds`, `lastSyncAt`, `lastIndexedAt`, `lastError`, `state`.
- `state`: `disabled` (flag off or no bindings), `ready`, `indexing` (pending work), `retrying` (rows in backoff), `degraded` (exhausted rows or incompatible vectors need attention).
- `indexed` means **"upsert accepted and D1 state recorded"**, not "proven queryable".    `pendingVisibility` counts vectors indexed within the expected Vectorize visibility window (default 180 s, matching the observed Vectorize lag). Semantic availability normally follows within seconds after the next sync batch; keyword search is immediate and hybrid falls back to keyword while waiting.
- Check Cloudflare dashboard usage for Workers AI neurons, Vectorize stored/queried dimensions, D1 rows and Workers CPU. The Worker logs nothing (`observability` disabled).
- If `exhaustedUpserts` or `retryingUpserts` grows, read `lastError` and check the troubleshooting guide (Workers AI quota, Vectorize index name/dimensions, schema migration 0003, timeout).

## E. Rebuilding the index or changing the embedding model

1. Export memories first (`export-all`, guide 14). Rebuild does not modify memory content, but exports are cheap insurance.
2. Re-embed everything with the current model (for example after recreating the Vectorize index) using the admin CLI:

   ```bash
   node scripts/buffymind.mjs sync-index --rebuild --limit 20
   ```

   With the MCP admin token: `sync_index { "rebuild": true, "limit": 20, "scope": "project" }`. Rebuilds are rate-limited per scope by `REBUILD_COOLDOWN_MS` (default 10 minutes); repeating too soon returns a rate-limit error. Repeat after the cooldown or use smaller `limit` values with normal `sync-index` (rebuild only enqueues; normal batches do the work). The cron also drains enqueued work while keyword fallback stays available.
3. Changing `EMBEDDING_MODEL`:
   - Same dimensions (for example another 1024-dimension model): update `EMBEDDING_MODEL` and deploy. Old vectors carry the old `model` and are rejected by semantic search; `incompatibleVectors`/`reconcileVectorState` (cron) or a rebuild re-enqueues them. Existing vector IDs are reused, so new vectors overwrite old ones in place. Run the backfill until complete. Keyword search stays available; hybrid falls back to keyword results until semantic results are ready.
   - Different dimensions: create a new Vectorize index with the new dimensions, update the `VECTORIZE` binding and `EMBEDDING_DIMENSIONS`, deploy, and reindex. A Vectorize index cannot change dimensions in place. Do not compare vectors from different models or dimensions.
   - Bump `EMBEDDING_SCHEMA_VERSION` only in code when the embedded text format changes; it is included in the content hash and stored per vector, so old vectors become incompatible and are re-embedded.
4. Orphan vectors left outside the normal delete flow are never returned because D1 verification drops them. To clean them up, recreate the Vectorize index (`wrangler vectorize delete`/`create`) and run a rebuild. Do not delete the index on a production instance you rely on.
5. Rollback an embedding model change: restore the previous `EMBEDDING_MODEL`/`EMBEDDING_DIMENSIONS` and rebuild, or set `SEMANTIC_SEARCH_ENABLED="false"` to use keyword search. Observations in D1 are never modified by indexing.

## F. Administrative security

- `index_status` and `sync_index` are hidden from requests authenticated with `MCP_TOKEN` unless `ADMIN_TOOLS_ENABLED="true"` is explicitly configured. The recommended setup uses a separate `MCP_ADMIN_TOKEN` secret and `BUFFYMIND_MCP_ADMIN_TOKEN` locally.
- An AI agent with the ordinary token cannot trigger massive reindexing, rebuilds or administrative status calls.
- Rebuilds are rate-limited per scope; `sync_index.limit` is capped at 50 per call; `sync_index` does not modify memory content.
- All inputs have size/count limits (observations ≤ 8,000 chars, ≤ 100 items per call, JSONL ≤ 1 MB, query ≤ 500 chars, limit 1–20). Scopes are validated enums.
- Never paste tokens in chats, issues or commits. The CLI never prints tokens.

## G. Quotas and cost control (Workers Free)

From Cloudflare documentation (December 2026; check official pages for current values):

- **Workers**: 100,000 requests/day, 10 ms CPU per HTTP request or scheduled invocation, 50 subrequests, 5 Cron Triggers per account. Minimum cron interval is 1 minute; UTC only. Trigger changes can take up to 15 minutes to propagate.
- **Workers AI**: 10,000 Neurons/day shared; `@cf/baai/bge-m3` listed at 1,075 Neurons per 1M input tokens.
- **Vectorize**: 5M stored vector dimensions and 30M queried vector dimensions per month on Workers Free; 100 indexes; 1,000 namespaces; max 50 results with metadata (`topK`). At 1024 dimensions, 5M stored dimensions allow about 4,882 vectors. Scoped searches issue one Vectorize query; searches without scope issue up to three (one per namespace).
- **D1**: FTS5 index and queues live in D1; search and sync use indexed queries and small batches.

Operational tips:

- Use `scope` in `search_memory` when possible: fewer vector queries and focused results.
- Keep `CRON_BATCH_SIZE` and `SYNC_BATCH_SIZE` small (default 10) to respect the daily Workers AI quota; queues resume across runs and days.
- Set `SEMANTIC_SEARCH_ENABLED: "false"` to stop embedding/vector calls while keeping keyword search; pending queues stay in D1.
- For keyword-only operation remove the `AI`/`VECTORIZE` blocks and the `triggers` block.
- Do not run the staging benchmark against production; it is opt-in and requires an empty dedicated staging instance.

## H. Local verification and rollback

Run locally:

```bash
cd server
npm ci
npm run typecheck
npm test                 # unit + SQLite integration + CLI + skipped remote suite
npm run test:workers     # Wrangler bundle + Miniflare/workerd: auth, admin, waitUntil, cron
npm run benchmark        # synthetic benchmark harness (simulated provider, NOT BGE-M3)
```

Rollback:

- **Disable semantic search**: set `SEMANTIC_SEARCH_ENABLED` to `"false"` or remove `ai`/`vectorize` bindings and deploy. Keyword search and all memory tools keep working; no memory is deleted.
- **Rollback Worker code**: `npx wrangler rollback`. Migration 0003 is additive; the previous Worker version keeps working with the expanded schema.
- **Remove the semantic schema** (test/staging only; export first): drop triggers, FTS5 table, vector tables and `index_meta` as listed in guide 05. The core graph tables are unchanged.
- **Delete the Vectorize index**: `npx wrangler vectorize delete buffymind-memory`. Run rebuild after recreating it later.
- **Restore memory data**: JSONL export format is unchanged; restore with guides 13/16.

## I. Real Cloudflare staging validation (opt-in)

The local suite uses simulated Workers AI/Vectorize. After creating a separate staging Worker/D1/Vectorize index (never production, synthetic data only), follow the staging procedure in [Hybrid search](../architecture/hybrid-search.md#staging-validation-procedure-pending-authorization). This validation was executed on isolated staging resources for v1.1.0: real BGE-M3 benchmark at `SEMANTIC_MIN_SCORE=0.50`, Vectorize visibility/deletion checks and tombstone reconciliation.

1. Verify `npx wrangler vectorize info buffymind-memory` shows dimensions `1024` and metric `cosine`.
2. `create_entities` returns quickly; `index_status` shows `pendingUpserts: 0` and `indexed` increments within the next background batch or cron run (within a few seconds in normal conditions).
3. `search_memory { "mode": "keyword" }` finds an exact technical term immediately after the write.
4. `search_memory { "mode": "semantic" }` finds a paraphrase in Italian and one in English once the vector is visible.
5. `search_memory` without `scope` searches all scopes; with `scope` never returns other scopes.
6. Deleting an observation makes it disappear from `search_memory` immediately; `index_status` shows pending deletes drained after the next sync/cron run.
7. `estimate`/measure latency, response size and index lag with `scripts/benchmark-staging.mjs`; run the threshold sweep by changing `SEMANTIC_MIN_SCORE` on staging.
8. Run `tests/remote/staging.test.ts` with `BUFFYMIND_RUN_REMOTE_TESTS=1` (synthetic data only).
9. Disable semantic search (`SEMANTIC_SEARCH_ENABLED="false"` or remove bindings): hybrid returns `fallback: true` keyword results and writes still succeed.
10. Confirm cron events in the Cloudflare dashboard and that no memory text appears in logs (observability stays disabled).
