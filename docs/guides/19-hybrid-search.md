# 19: Hybrid Search Operations and Tuning

Operational procedures for enabling, migrating, backfilling, monitoring, tuning, and validating BuffyMind hybrid search (`search_memory`). For architecture, ranking math, consistency guarantees, and benchmark design, see [Hybrid search architecture](../architecture/hybrid-search.md).

## 1. Enable hybrid search on an existing installation

1. Export all scopes ([Guide 14](14-export-backup.md)).
2. Create the Vectorize index (1024 dimensions, cosine):

```bash
cd server
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

3. Update your local `server/wrangler.jsonc` with the `triggers`, `vars`, `ai`, and `vectorize` blocks from `server/wrangler.jsonc.example` (keeping your existing `database_id`):

```jsonc
"triggers": { "crons": ["*/5 * * * *"] },
"vars": {
  "SEMANTIC_SEARCH_ENABLED": "true",
  "SEMANTIC_MIN_SCORE": "0.50",
  "SYNC_BATCH_SIZE": "10",
  "CRON_BATCH_SIZE": "10",
  "SYNC_MAX_ATTEMPTS": "8",
  "VECTORIZE_VISIBILITY_WINDOW_MS": "180000",
  "REBUILD_COOLDOWN_MS": "600000"
},
"ai": { "binding": "AI" },
"vectorize": [{ "binding": "VECTORIZE", "index_name": "buffymind-memory" }]
```

4. Apply all pending migrations (`0001` through `0006`), deploy, and set `MCP_ADMIN_TOKEN`:

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret put MCP_ADMIN_TOKEN
```

5. Backfill drains automatically via `ctx.waitUntil` and the 5-minute Cron Trigger. To accelerate a large backfill from an admin shell:

```bash
export BUFFYMIND_MCP_URL="https://<worker-host>/mcp"
export BUFFYMIND_MCP_TOKEN="<MCP_TOKEN>"
export BUFFYMIND_MCP_ADMIN_TOKEN="<MCP_ADMIN_TOKEN>"
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
```

Repeat `sync-index --limit 20` until `pendingUpserts`, `pendingDeletes`, and `pendingTombstones` are `0`. Allow 90 to 180 seconds for Vectorize visibility (`pendingVisibility` tracks this window).

6. Verify with a hybrid query:

```bash
node scripts/buffymind.mjs search-memory "relational database choice" --scope project --mode hybrid
```

## 2. Monitoring (`index-status`)

Run `node scripts/buffymind.mjs index-status` (admin token required). Key fields:
- `state`:
  - `disabled`: bindings absent or `SEMANTIC_SEARCH_ENABLED="false"`.
  - `ready`: all queues empty and no incompatible vectors.
  - `indexing`: pending upserts, deletes, or tombstones with no retries yet.
  - `retrying`: rows backing off after transient errors.
  - `degraded`: `exhaustedUpserts > 0`, `exhaustedDeletes > 0`, or `incompatibleVectors > 0`.
- `pendingVisibility`: vectors accepted within `VECTORIZE_VISIBILITY_WINDOW_MS` (default 180 s) that may not yet appear in Vectorize queries.
- `pendingTombstones`: uncertain mutations awaiting double `getByIds` confirmation.
- `lastError`: sanitized, truncated error from the queues (never memory text).

If rows are exhausted after a transient Cloudflare outage, fix the cause and run:

```bash
node scripts/buffymind.mjs sync-index --retry-exhausted --limit 20
```

## 3. Tuning parameters

All knobs live in `server/wrangler.jsonc` `vars` (see [Configuration reference](../reference/configuration.md)):
- `SEMANTIC_MIN_SCORE` (default `0.50`): raise (for example `0.55`) to cut false positives; lower (for example `0.45`) to increase recall on short/abstract queries.
- `SYNC_BATCH_SIZE` / `CRON_BATCH_SIZE` (default `10`): keep small on the Free plan to stay within 10 ms CPU/run and daily Workers AI Neuron limits.
- `VECTORIZE_VISIBILITY_WINDOW_MS` (default `180000`): covers the observed 90 to 180 s Vectorize visibility lag.
- `REBUILD_COOLDOWN_MS` (default `600000`): 10-minute atomic cooldown on `sync_index { rebuild: true }`.

## 4. Rebuilding the index or changing the embedding model

1. Export all scopes first ([Guide 14](14-export-backup.md)).
2. **Same dimensions** (for example another 1024-dim model): update `EMBEDDING_MODEL`, deploy, and either let cron reconcile `incompatibleVectors` or run a rebuild once:

```bash
node scripts/buffymind.mjs sync-index --rebuild --limit 20
node scripts/buffymind.mjs sync-index --limit 20   # repeat until pendingUpserts == 0
```

3. **Different dimensions**: Vectorize index dimensions cannot change in place. Create a new Vectorize index with the target dimensions, update `vectorize[0].index_name` and `EMBEDDING_DIMENSIONS`, deploy, and run `sync-index --rebuild --limit 20` followed by `sync-index --limit 20` until drained.

Keyword search stays available throughout any rebuild.

## 5. Rollback and disabling semantic search

- **Disable semantic search without data loss**: set `SEMANTIC_SEARCH_ENABLED="false"` (or remove `ai`, `vectorize`, `triggers`) and deploy. Hybrid queries fall back to FTS5 keyword search (`fallback: true`).
- **Rollback Worker code**: `npx wrangler rollback` (safe with additive migrations `0003` through `0006`).
- **Delete Vectorize index**: `npx wrangler vectorize delete buffymind-memory`.

## 6. Opt-in staging validation and real benchmark

Run only against a dedicated, empty staging Worker, D1 database, and Vectorize index (never production; synthetic data only). Real staging runs consume Workers AI and Vectorize quota; ask for approval before an expensive full benchmark.

```bash
cd server
BUFFYMIND_RUN_REMOTE_TESTS=1 \
BUFFYMIND_STAGING_URL="https://<staging-worker>/mcp" \
BUFFYMIND_STAGING_TOKEN="<staging-MCP_TOKEN>" \
BUFFYMIND_STAGING_ADMIN_TOKEN="<staging-MCP_ADMIN_TOKEN>" \
BUFFYMIND_STAGING_ID="<staging-identity>" \
BUFFYMIND_STAGING_TEST_HYBRID=1 \
npx vitest run tests/remote/staging.test.ts

BUFFYMIND_RUN_STAGING_BENCHMARK=1 \
BUFFYMIND_STAGING_URL="https://<staging-worker>/mcp" \
BUFFYMIND_STAGING_TOKEN="<staging-MCP_TOKEN>" \
BUFFYMIND_STAGING_ADMIN_TOKEN="<staging-MCP_ADMIN_TOKEN>" \
BUFFYMIND_STAGING_ID="<staging-identity>" \
node ../scripts/benchmark-staging.mjs --json staging-benchmark-report.json
```

Set `BUFFYMIND_PRODUCTION_HOST` to your real production hostname to make both scripts refuse it explicitly. They also require a staging-like hostname unless `BUFFYMIND_ALLOW_NON_STAGING_HOST=1` is set, and verify `/identity` reports `environment: "staging"` and the expected `stagingId`. Use `BUFFYMIND_BENCHMARK_QUERY_LIMIT` or `BUFFYMIND_BENCHMARK_OBSERVATION_LIMIT` for bounded smoke runs.

Dataset and calibration notes:

- The fixed benchmark dataset contains 50 synthetic observations and 162 queries: 62 calibration and 100 evaluation. Tune only on calibration.
- The script captures raw keyword and semantic candidates at the deployed `SEMANTIC_MIN_SCORE`, then recalculates each candidate threshold by filtering/re-ranking semantic candidates **before** RRF fusion, preserving valid keyword candidates and recomputing ranking and metrics. It does not filter already fused results.
- Candidate thresholds below the deployed score are not reconstructed because deployed responses omit lower-scoring semantic candidates; run with a lower configured threshold to evaluate them.
- Local `npm run benchmark` uses a deterministic simulated embedding provider (NOT BGE-M3) and validates code behavior only. The staging report is a real Cloudflare measurement; offline calibration estimates are recalculated from captured candidates and are distinct from both. No real staging benchmark was run for the 1.2.0 hardening changes.

Verify `GET https://<staging-worker>/identity` returns `200` for the admin token and `404` for the member token, and confirm Cron Trigger invocations succeed in the Cloudflare dashboard.
