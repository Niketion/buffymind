# Hybrid Search Operations

This guide covers enabling hybrid search on an existing installation, monitoring index health, tuning search parameters, rebuilding vectors, and running opt-in staging benchmarks.

For the underlying ranking algorithm, consistency model, and benchmark calibration details, see [Hybrid Search Architecture](../architecture/hybrid-search.md).

## 1. Enable hybrid search on an existing installation

1. Export all three scopes ([Import and Export](import-and-export.md#export-and-backup)).
2. Create the Vectorize index (1024 dimensions, cosine):

```bash
cd server
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

3. Update `server/wrangler.jsonc` with the `triggers`, `vars`, `ai`, and `vectorize` blocks from `server/wrangler.jsonc.example` while keeping your existing `database_id`:

```jsonc
"triggers": { "crons": ["*/5 * * * *"] },
"vars": {
  "MEMORY_POLICY_ENABLED": "true",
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

4. Apply pending migrations (`0001` through `0006`), deploy, and ensure `MCP_ADMIN_TOKEN` is set:

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret put MCP_ADMIN_TOKEN
```

5. Backfill drains automatically via `ctx.waitUntil` and the 5-minute Cron Trigger. To accelerate backfill from an admin shell (with `BUFFYMIND_MCP_URL`, `BUFFYMIND_MCP_TOKEN`, and `BUFFYMIND_MCP_ADMIN_TOKEN` set):

```bash
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
```

Repeat `sync-index --limit 20` until `pendingUpserts`, `pendingDeletes`, and `pendingTombstones` are `0`. Allow 90 to 180 seconds for Vectorize visibility (`pendingVisibility` tracks this window).

6. Verify with a hybrid query:

```bash
node scripts/buffymind.mjs search-memory "relational database choice" --scope project --mode hybrid
```

## 2. Monitoring (`index-status`)

Run `node scripts/buffymind.mjs index-status` (requires `BUFFYMIND_MCP_ADMIN_TOKEN`). Key response fields:

- `state`:
  - `disabled`: `AI`/`VECTORIZE` bindings are absent or `SEMANTIC_SEARCH_ENABLED="false"`.
  - `ready`: all queues are empty and no incompatible vectors exist.
  - `indexing`: pending upserts, deletes, or tombstones with no retries yet.
  - `retrying`: rows backing off after transient errors.
  - `degraded`: `exhaustedUpserts > 0`, `exhaustedDeletes > 0`, or `incompatibleVectors > 0`.
- `pendingVisibility`: vectors accepted within `VECTORIZE_VISIBILITY_WINDOW_MS` (default 180 s) that may not yet appear in Vectorize queries.
- `pendingTombstones`: uncertain vector mutations awaiting double `getByIds` confirmation.
- `lastError`: sanitized, truncated error message from the sync queues (never memory text).

If rows are exhausted after a transient Cloudflare outage, resolve the cause and run:

```bash
node scripts/buffymind.mjs sync-index --retry-exhausted --limit 20
```

## 3. Tuning parameters

All settings live in `server/wrangler.jsonc` under `vars` (see [Configuration Reference](../reference/configuration.md)):

- `SEMANTIC_MIN_SCORE` (default `0.50`): raise (for example `0.55`) to reduce false positives; lower (for example `0.45`) to increase recall on short or abstract queries.
- `SYNC_BATCH_SIZE` and `CRON_BATCH_SIZE` (default `10`): keep small on the Cloudflare Free plan to stay within 10 ms CPU/run and daily Workers AI Neuron quotas.
- `VECTORIZE_VISIBILITY_WINDOW_MS` (default `180000`): covers the observed 90 to 180 s Vectorize visibility lag.
- `REBUILD_COOLDOWN_MS` (default `600000`): 10-minute atomic cooldown on `sync_index { rebuild: true }`.

## 4. Rebuilding the index or changing the embedding model

1. Export all scopes first ([Import and Export](import-and-export.md#export-and-backup)).
2. **Same dimensions** (for example another 1024-dim model): update `EMBEDDING_MODEL` in `server/wrangler.jsonc`, deploy, and either let the Cron Trigger reconcile `incompatibleVectors` or run a rebuild once:

```bash
node scripts/buffymind.mjs sync-index --rebuild --limit 20
# Repeat until pendingUpserts == 0:
node scripts/buffymind.mjs sync-index --limit 20
```

3. **Different dimensions:** Vectorize index dimensions are immutable. Create a new Vectorize index with the new dimensions, update `vectorize[0].index_name` and `EMBEDDING_DIMENSIONS`, deploy, and run `sync-index --rebuild --limit 20` followed by `sync-index --limit 20` until drained.

Keyword search stays available throughout any rebuild.

## 5. Disabling semantic search

To disable semantic search without losing stored memories, set `SEMANTIC_SEARCH_ENABLED="false"` (or remove the `ai`, `vectorize`, and `triggers` blocks) in `server/wrangler.jsonc` and redeploy. Hybrid queries fall back to D1 FTS5 keyword search (`fallback: true`). To remove the Vectorize index as well, run `npx wrangler vectorize delete buffymind-memory`.

## 6. Opt-in staging validation and real benchmark

Run remote tests and staging benchmarks only against a dedicated, empty staging Worker, D1 database, and Vectorize index using synthetic data. Never run them against production. Real staging benchmarks consume Workers AI and Vectorize quota.

macOS and Linux example (on PowerShell, set `$env:<VAR> = "..."` before running the command):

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

Safety guards:
- Set `BUFFYMIND_PRODUCTION_HOST` to your real production hostname so both scripts refuse it explicitly.
- Both scripts require a staging-like hostname (`staging`, `stage`, `test`, or `dev`) unless `BUFFYMIND_ALLOW_NON_STAGING_HOST=1` is set, and verify that `GET /identity` returns `environment: "staging"` and the expected `stagingId`.
- Use `BUFFYMIND_BENCHMARK_QUERY_LIMIT` or `BUFFYMIND_BENCHMARK_OBSERVATION_LIMIT` for bounded smoke runs.

Methodology notes:
- The benchmark dataset (`server/tests/eval/benchmark-dataset.json`) contains 50 synthetic observations and 162 queries: 62 calibration and 100 evaluation. Tune thresholds only on the calibration split.
- `scripts/benchmark-staging.mjs` captures raw keyword and semantic candidates at the deployed `SEMANTIC_MIN_SCORE`, then recalculates each candidate threshold by filtering and re-ranking semantic candidates **before** RRF fusion while preserving valid keyword candidates. Candidate thresholds below the deployed `SEMANTIC_MIN_SCORE` cannot be reconstructed from deployed responses.
- Local `npm run benchmark` uses a deterministic simulated embedding provider (not BGE-M3) and validates code behavior only. No new real Cloudflare staging benchmark was run for v1.2.0.
