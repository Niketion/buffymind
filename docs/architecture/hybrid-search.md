# Hybrid Memory Retrieval Engine

BuffyMind keeps Cloudflare D1 as the single source of truth for the Knowledge Graph and adds an optional Hybrid Memory Retrieval Engine on top of it:

- **Keyword search**: Cloudflare D1 SQLite FTS5 index with BM25 ranking.
- **Semantic search**: Cloudflare Workers AI embeddings (`@cf/baai/bge-m3`, 1024 dimensions) stored in Cloudflare Vectorize with cosine similarity.
- **Hybrid search**: Reciprocal Rank Fusion (RRF) of the keyword and semantic result lists.

Existing tools (`search_nodes`, `open_nodes`, `read_graph`, graph writes, JSONL import/export) keep their behavior. The tool `search_memory` returns observation-level results. Maintenance tools (`index_status`, `sync_index`) are administrative: they are not exposed to the regular memory token by default.

## Architecture

```mermaid
flowchart LR
    FB["Freebuff / AI agent"] -->|"POST /mcp + MCP_TOKEN"| W["Cloudflare Worker"]
    CLI["CLI + MCP_ADMIN_TOKEN"] -->|"POST /mcp"| W
    W --> T["MCP tools"]
    T --> W1["Write tools: D1 transaction"]
    T --> SM["search_memory"]
    T --> ADM["Admin tools: index_status / sync_index"]
    W1 --> D1[("Cloudflare D1 - source of truth")]
    D1 -->|"triggers: FTS5 rows + outbox"| FTS["FTS5 index (BM25)"]
    D1 -->|"outbox / delete queue"| SYNC["Vector sync worker"]
    W1 -.->|"ctx.waitUntil(bounded batch)"| SYNC
    CRON["Cron Trigger scheduled()"] --> SYNC
    CRON --> REC["reconcileVectorState (bounded)"]
    REC --> D1
    SYNC --> AI["Workers AI - bge-m3 embeddings"]
    SYNC --> V[("Cloudflare Vectorize - namespaces per scope")]
    SM --> FTS
    SM -->|"query embedding"| AI
    SM -->|"topK vectors"| V
    SM -->|"verify IDs, scope, content hash, text"| D1
    ADM --> D1
    classDef source fill:#24583d,stroke:#74ae5a,color:#fff
    class D1 source
```

### Modules

| Module | Role |
|---|---|
| `server/src/search/types.ts` | Shared search, ranking, vector index and metadata types |
| `server/src/search/validation.ts` | Zod input schemas, defaults and input size limits |
| `server/src/search/repository.ts` | Persistence boundary: FTS5 query and D1 observation fetch with vector state |
| `server/src/search/keyword.ts` | Safe FTS5 query building and BM25 keyword search |
| `server/src/search/semantic.ts` | Query embedding, Vectorize query, D1 + state verification, scope filtering |
| `server/src/search/ranking.ts` | Reciprocal Rank Fusion, deduplication and deterministic ordering |
| `server/src/search/hybrid.ts` | Mode orchestration and keyword fallback |
| `server/src/search/vectorize.ts` | Narrow adapter over the Cloudflare Vectorize binding |
| `server/src/embeddings/provider.ts` | `EmbeddingProvider` interface, text builder, schema version, vector validation |
| `server/src/embeddings/cloudflare.ts` | Workers AI implementation with batching and timeouts |
| `server/src/indexing/sync.ts` | Persistent vector outbox worker: leases, fencing, retries, exhaustion |
| `server/src/indexing/reindex.ts` | Status snapshot, rebuild enqueue, cooldown, bounded reconciliation |
| `server/src/config.ts` | Bindings, feature flags, limits, timeouts, cron batch and retry settings |
| `server/src/index.ts` | MCP handler, Bearer auth with member/admin roles, `fetch`, `scheduled` |
| `server/migrations/0002_hybrid_search.sql` | FTS5 table, triggers, vector state and queues, backfill |
| `server/migrations/0003_hardening.sql` | Schema version, retry exhaustion columns, `index_meta` (additive) |

The search logic does not depend on the MCP transport. `hybrid.ts` receives dependencies (D1, `EmbeddingProvider`, vector index, limits) so the same code runs in the Worker and in tests with injected fakes.

## Memory lifecycle

1. **Write**: `create_entities`, `add_observations`, `delete_*` or `import_memory` write D1 in one transaction. Triggers on `observations` update FTS5 rows and the persistent queues in the same transaction:
   - insert → FTS insert + `vector_outbox` row;
   - delete → FTS delete + remove pending outbox + invalidate `observation_vectors` + `vector_delete_queue` row;
   - update of content/entity/scope → FTS reindex + invalidate vector state + reset outbox row.
2. **Immediate keyword availability**: FTS5 is updated atomically with the write; keyword search sees the new or deleted text immediately.
3. **Background sync after writes**: observation write tools schedule one bounded batch (`SYNC_BATCH_SIZE`, default 10) with `ExecutionContext.waitUntil()`. Memory writes never wait for Workers AI or Vectorize and never fail because they are down.
4. **Cron recovery**: the `scheduled()` handler processes bounded batches of pending, retrying and stale rows (default `CRON_BATCH_SIZE` 10 upserts, 100 deletes) and reconciles derived state. Claim leases prevent duplicate processing by overlapping runs.
5. **Search**: `search_memory` runs keyword and/or semantic retrieval. Every semantic candidate is verified in D1 (existence, scope, current content hash, active model/dimensions/schema) before being returned.
6. **Delete cleanup**: D1 removal is immediately authoritative for search; the queued Vectorize delete is cleanup. If a vector upsert was in flight during deletion, the sync worker re-enqueues the delete when it detects the missing observation.

## Automatic synchronization

D1 queues are the reliable recovery mechanism; `sync_index` is an administrative tool, not a prerequisite.

- **Claim**: each sync run claims rows with a random `claim_token` and a `locked_until` lease (default 60 s). The claim update and row selection run in one D1 batch transaction, so concurrent Workers do not process the same row at the same time.
- **Processing order**: deletes first, then upserts.
- **Deduplication**: identical embedding texts in one batch use one Workers AI call; observations already indexed with the same scope, model, dimensions, schema version and content hash are skipped.
- **Retry with backoff and jitter**: failed rows store `attempts`, a sanitized `last_error` (never memory text) and `locked_until = now + min(maxDelay, base × 2^(attempts-1)) × jitter`, with base 30 s, max 15 min and multiplicative jitter in `[0.8, 1.0]`.
- **Exhausted retries**: after `SYNC_MAX_ATTEMPTS` (default 8) the row is **not dropped**. It stays in the queue with `exhausted_at` set, is excluded from automatic claims, appears in `index_status` (`exhaustedUpserts` / `exhaustedDeletes`, state `degraded`), and can be retried explicitly with `sync_index { retryExhausted: true }` or `rebuild: true`.
- **Lease expiry / crash recovery**: after a crash or timeout the lease expires and another run reclaims the row. A worker whose lease expired or whose row was reset by an update/rebuild/import detects the lost claim after the Vectorize upsert: it invalidates `observation_vectors` for that observation and re-enqueues the current observation. The next sync re-embeds it and overwrites the stale vector. Search rejects the stale vector in the meantime because the content hash no longer matches D1.
- **Delete race**: if the observation was deleted while its upsert was in flight, the worker checks D1 after the upsert and inserts a new `vector_delete_queue` row if needed (for example when another worker already processed the delete before the stale upsert landed).
- **Reconciliation**: `scheduled()` runs a bounded `reconcileVectorState`: orphan state rows (observation missing or scope changed) are removed and queued for vector deletion; state rows from another model, dimension or embedding schema are invalidated and re-enqueued for embedding.
- **Observability**: `processVectorSync` records `index_meta.last_sync_at`.

### Cron Trigger configuration

`server/wrangler.jsonc.example` includes:

```jsonc
"triggers": { "crons": ["*/5 * * * *"] }
```

The interval is configurable. Cloudflare limits verified in December 2026 for the Workers Free plan:

- 5 Cron Triggers per account, UTC only, minimum interval 1 minute;
- 10 ms CPU time per scheduled invocation, 50 subrequests, 15 minutes wall time (waiting on I/O does not count as CPU);
- trigger changes can take up to 15 minutes to propagate; the dashboard keeps the 100 most recent cron events.

A run that finds no work performs a few small indexed D1 queries and stops. With `SEMANTIC_SEARCH_ENABLED="false"` or without `AI`/`VECTORIZE` bindings, `scheduled()` returns immediately. Keyword-only installations can remove the `triggers` block to save an account slot.

## Consistency model

D1 and Vectorize do not share a transaction. BuffyMind does **not** claim distributed atomicity or exactly-once processing. What is actually guaranteed:

| Property | Guarantee |
|---|---|
| Memory write + FTS5 + queue enqueue | Atomic in one D1 transaction (SQLite triggers) |
| Keyword search visibility | Immediate after the D1 write commits |
| Deleted memory in results | Never returned by keyword or semantic search; semantic results are verified against D1 |
| Stale/old vector in results | Never returned: metadata ID/scope/model/hash **and** `observation_vectors` scope/model/dimensions/schema/content hash must match the current D1 observation |
| Vector indexing | At-least-once with idempotent upserts/deletes; retries, leases and fencing prevent stale workers from committing state |
| Vectorize visibility | **Eventually consistent.** The upsert/delete call returns a mutation ID when accepted; the vector may take seconds to become queryable (Cloudflare also acknowledges this) |
| Ordering of concurrent Vectorize mutations | Not relied on. If an outdated upsert lands after a newer one, D1 fencing re-enqueues the observation and search ignores the stale vector until re-indexed |
| Queue durability | Persistent D1 rows; failed rows retry; exhausted rows remain visible and recoverable |

### Eventual consistency of Vectorize

- `observation_vectors` means **"upsert accepted and D1 state recorded"**, not "proven queryable".
- `index_status` exposes:
  - `pendingVisibility`: vectors recorded within `VECTORIZE_VISIBILITY_WINDOW_MS` (default 180 s, covering the observed Vectorize visibility lag) — the expected window in which semantic queries may still miss them;
  - `indexed`, `incompatibleVectors`, `pendingUpserts`, `retryingUpserts`, `exhaustedUpserts`, `pendingDeletes`, `retryingDeletes`, `exhaustedDeletes`, `oldestPendingAgeSeconds`, `lastSyncAt`, `lastIndexedAt`, `state` (`disabled`, `ready`, `indexing`, `retrying`, `degraded`).
- Expected delay between save and semantic availability: normally the next background batch (immediately after a write via `waitUntil`, usually seconds) plus Vectorize's asynchronous indexing time (typically a few seconds). Keyword search is available immediately, and hybrid search falls back to keyword while semantic results are missing.
- No aggressive polling is performed: the Worker does not query Vectorize to verify each vector (that would consume queried-dimension quota). Visibility is verified by the opt-in staging benchmark (real index lag measurement) and can be inspected with a single `search_memory` query against a test instance. A periodic reconciliation only reads/writes D1 and enqueues fixes; it does not call Vectorize unless there is work.

## Search modes

### Keyword (`mode: "keyword"`)

- FTS5 over `observations_fts` (external-content table on `observations`, tokenizer `unicode61 remove_diacritics 2`).
- Query terms are extracted, common Italian/English stopwords removed, each term quoted and joined with `OR`. FTS5 operators from user input are literal terms; SQL uses bound parameters.
- Ranked by SQLite `bm25()` ascending. Returned `score` is `-bm25` (higher is better, not a probability).
- Scope filter applied in SQL.

### Semantic (`mode: "semantic"`)

1. Embed the query with the configured model.
2. Query Vectorize once per requested scope namespace (`topK = min(50, max(limit * 4, 10))`, `returnMetadata: "all"`). Without `scope`, up to three namespace queries run in parallel.
3. Keep matches with `score >= SEMANTIC_MIN_SCORE` whose metadata matches namespace, active model, ID format and content hash.
4. Fetch observations from D1 by primary key with entity join and `observation_vectors` state.
5. Accept the vector only if the observation exists, scope matches, vector ID matches, `observation_vectors` matches active model/dimensions/schema/content hash, and the metadata hash matches the SHA-256 of the current embedding text (schema version included).

The returned `score` is Vectorize cosine similarity (index metric `cosine`), not a probability.

### Hybrid (`mode: "hybrid"`, default)

- Runs keyword and semantic retrieval in parallel with the requested `limit`.
- Deduplicates by observation ID and fuses both ranked lists with RRF: `score = Σ 1 / (k + rank)`, `k = 60`, 1-based ranks.
- Before fusion, multi-token keyword candidates must match at least two distinct significant terms or one exact identifier. This gate prevents a single common term in an OR query from adding false positives when semantic search is empty or weak. Single-token queries, exact identifiers, pure keyword mode and keyword fallback keep their behavior.
- If Workers AI or Vectorize is unavailable, times out, or bindings are missing, hybrid returns keyword results with `fallback: true`, `fallbackReason` (`semantic_unavailable` or `semantic_disabled`) and `retrieval: "keyword"`.

## Embedding granularity and versioning

One vector per observation. Embedded text:

```text
<entity name> (<entity type>)
<observation content>
```

Truncated to 8,000 characters. Original text stays in D1 and is never stored in Vectorize metadata.

- **Vector ID**: `obs-<observation id>` (D1 `observations.id`, stable, never reused).
- **Namespace**: scope (`personal`, `professional`, `project`).
- **Metadata**: `observationId`, `scope`, `model`, `contentHash` only.
- **Content hash**: SHA-256 of `<schema version>\n<embedding text>`.

Versioning and model changes:

- `EMBEDDING_SCHEMA_VERSION` (`"v1"`) is stored in `observation_vectors.schema_version` and included in the content hash. Bump it to force re-embedding when the embedding text contract changes.
- Changing `EMBEDDING_MODEL` does not compare vectors across models: metadata and stored state carry the model, and semantic search accepts only the active model.
- If dimensions change, create a new Vectorize index with the new dimensions, update the `VECTORIZE` binding and `EMBEDDING_DIMENSIONS`, deploy, then reindex. A Vectorize index dimension cannot be changed in place.
- Incompatible stored states (old model/dimensions/schema) are detected by `index_status.incompatibleVectors` and reconciled in bounded batches by cron, or immediately with `sync_index { rebuild: true }`.
- Reindexing is idempotent: vector IDs are reused, so upserts overwrite in place. Keyword search remains available throughout; semantic search ignores old-generation vectors.
- Rollback: restore the previous `EMBEDDING_MODEL`/`EMBEDDING_DIMENSIONS` and rebuild, or set `SEMANTIC_SEARCH_ENABLED="false"` to keep keyword search while preserving all observations in D1. No observation is modified by indexing operations.

## Security and operational controls

- **Two roles**: `MCP_TOKEN` grants ordinary memory tools. `MCP_ADMIN_TOKEN` (separate secret) grants administrative tools (`index_status`, `sync_index`). Without `MCP_ADMIN_TOKEN`, admin tools are not registered unless `ADMIN_TOOLS_ENABLED="true"` is set explicitly for a single-token deployment. Both tokens are compared by SHA-256 with a constant-time loop.
- **Least privilege**: an AI agent with the ordinary token cannot call `sync_index` or `index_status`; maintenance is done from the CLI (`BUFFYMIND_MCP_ADMIN_TOKEN`).
- **Rate limiting**: `sync_index` has a bounded `limit` (1–50) and `rebuild` is limited by `REBUILD_COOLDOWN_MS` (default 10 minutes per scope or all scopes, stored in `index_meta`). `--retry-exhausted` is explicit.
- **Input validation**: Zod limits: query ≤ 500 chars, limit 1–20, scope enum, observation ≤ 8,000 chars, names ≤ 200 chars, ≤ 100 items per call, JSONL ≤ 1,000,000 chars. FTS terms are quoted and bound as SQL parameters.
- **Scope isolation**: Vectorize namespaces, metadata validation, and D1 re-verification. No result from another scope is returned.
- **Prompt injection**: memory text is data, not instructions; the skill and Account Instructions state this explicitly. MCP responses contain memory text only to the caller; server logs do not.
- **No sensitive logs**: `observability` is disabled; error fields store sanitized truncated messages; status returns counts and timestamps only; no tokens or memory text are logged or returned by maintenance tools.

## Backup, disaster recovery and rollback

- **Portable backup**: JSONL per scope via `export_memory` or CLI `export-all <dir>`. Format is unchanged (`@modelcontextprotocol/server-memory`).
- **Restore into an empty database**: apply migrations `0001`, `0002`, `0003`; import each scope with `import_memory` (merge or replace). Triggers recreate FTS5 rows and enqueue vector upserts automatically; relations are restored only when both entities exist; duplicates are ignored.
- **FTS5 rebuild**: triggers should keep FTS5 in sync; if needed (manual repair), run `INSERT INTO observations_fts(observations_fts) VALUES ('rebuild');`.
- **Vector rebuild**: wait for cron/`waitUntil` or run `sync_index { limit: 50 }` in a loop (or with `rebuild: true` once) until `pendingUpserts` and `pendingDeletes` are 0.
- **Local disaster recovery test**: `server/tests/backup-dr.test.ts` exports all three scopes, restores into a fresh database, verifies graph equality, FTS keyword search, vector rebuild and duplicate-free merge. It runs in every local test run.
- **Migration 0003 is additive**: new columns have defaults and `index_meta` is new; core graph tables and JSONL contract are unchanged. Rolling back the Worker code to the previous version keeps working with the expanded schema (the old code ignores the new columns/tables). Do not drop tables/columns without a backup and explicit approval.
- **D1 export limitation**: Cloudflare D1 SQL export does not support databases with virtual tables (FTS5 is a virtual table). Use BuffyMind JSONL exports, or temporarily drop/recreate `observations_fts` around a D1 export (see `docs/guides/05-migrations.md`).

## Retrieval benchmark

Dataset: `server/tests/eval/benchmark-dataset.json` — 50 synthetic observations and 136 queries (36 calibration, 100 evaluation) across Italian and English; categories: personal preferences, professional facts, project decisions, proper names, technical identifiers, cross-language, synonyms, paraphrases, negations, contradictory dated facts, ambiguous queries, negative queries, scoped and unscoped queries. Ground truth is the exact set of relevant observation contents; calibration and evaluation query texts are disjoint.

Metrics definitions:

- **Precision@k** = mean over answerable queries of `(relevant items in top k) / k`. Denominator: answerable queries; results shorter than k count missing positions as not relevant.
- **Recall@k** = mean over answerable queries of `(relevant items in top k) / |relevant|`. Denominator: answerable queries.
- **MRR** = mean of `1 / rank of first relevant item`. Denominator: answerable queries.
- **NDCG@5** = mean of `DCG@5 / IDCG@5` with binary gains (`1/log2(rank+1)`), ideal ranking has `min(|relevant|, 5)` relevant items. Denominator: answerable queries.
- **False positive rate** = negative queries (no relevant answers) returning at least one result / total negative queries.
- **Scope violations** = count of returned items whose scope differs from the requested scope.

Simulated benchmark results (deterministic fake embedding provider, **NOT BGE-M3** — these numbers validate the harness and fusion logic, not real model quality), evaluation split, threshold 0.35:

| mode | P@1 | P@3 | P@5 | R@1 | R@3 | R@5 | MRR | NDCG@5 | FPR | scope violations |
|---|---|---|---|---|---|---|---|---|---|---|
| keyword | 0.744 | 0.287 | 0.174 | 0.727 | 0.831 | 0.837 | 0.789 | 0.799 | 0.071 | 0 |
| semantic | 0.523 | 0.236 | 0.149 | 0.506 | 0.680 | 0.709 | 0.606 | 0.631 | 0.857 | 0 |
| hybrid | 0.802 | 0.322 | 0.195 | 0.785 | 0.930 | 0.942 | 0.859 | 0.878 | 0.857 | 0 |

Threshold sweep (evaluation split): semantic R@5 falls from 0.709 at 0.35 to 0.558 at 0.60; hybrid R@5 stays 0.942→0.930 while FPR falls 0.857→0.429. These synthetic false positives are unrealistic; they only show that the sweep works. The default `SEMANTIC_MIN_SCORE` is `0.50`, calibrated on the real BGE-M3 staging benchmark with the expanded negative calibration set; do not change it based on simulated results.

Real BGE-M3 benchmark: `scripts/benchmark-staging.mjs` requires an empty dedicated staging instance plus explicit opt-in. It imports the synthetic observations, waits for real vector visibility, measures both splits for all modes, latency P50/P95/P99, response size, index lag, and cleans up. On 18 December 2026 the staging run at `SEMANTIC_MIN_SCORE=0.50` measured hybrid evaluation P@1 0.860, R@5 0.884, NDCG@5 0.875 and FPR 0; calibration FPR 0.133 (4/30) and zero scope violations. Hybrid did not degrade P@1, NDCG@5 or R@5 versus semantic. The visibility test measured about 82 s of Vectorize visibility lag, a 185 s `pendingVisibility` drop for the 180 s window, about 88 s of physical deletion lag via Vectorize `getByIds`, and tombstone reconciliation returning all queues to 0.

## Performance and Free Tier

Measurement plan (prepared, real values pending staging authorization):

| Metric | Source |
|---|---|
| Search latency P50/P95/P99, response bytes, index lag | `scripts/benchmark-staging.mjs` |
| Embedding latency | Cloudflare Workers AI metrics in dashboard; wrapper timings in local tests |
| Vectorize queries | One per scoped search, up to three without scope; dashboard |
| D1 rows read/written and CPU time | Cloudflare dashboard (Workers/D1 analytics) |
| Embedding size | 1024 float32 dimensions (≈4 KB per vector raw) |

Scope-less searches query up to three Vectorize namespaces. A shared index with metadata filtering would use one query without scope, but requires metadata indexes, can suffer top-k starvation across scopes, and would need careful server-side filtering; the namespace design is kept because isolation is enforced by Vectorize before topK and by D1, and scoped searches (the recommended default) use one query.

Free plan limits (documentation checked December 2026; verify official pages before relying on them):

| Service | Workers Free allowance | Impact at 1024 dimensions |
|---|---|---|
| Workers | 100,000 requests/day, 10 ms CPU per invocation/request or scheduled run, 50 subrequests, 5 Cron Triggers/account | Cron batch defaults to 10 upserts; `waitUntil` sync is bounded |
| Workers AI | 10,000 Neurons/day shared; BGE-M3 listed at 1,075 Neurons per 1M input tokens | Short observation and query embeddings use a small fraction |
| Vectorize | 5M stored vector dimensions (~4,882 vectors at 1024 dims), 30M queried vector dimensions/month, 100 indexes, 1,000 namespaces | One query per scoped search; three without scope |
| D1 | 5M rows read/day, 100k rows written/day, 5 GB storage | FTS5 and queues live in D1; search/sync use indexed queries |
| Cron Triggers | 5 per account, minimum every minute | One trigger every 5 minutes by default; produced work is bounded |

The Worker writes no logs. D1 stores no vector data; Vectorize metadata contains no observation text.

## Testing strategy

| Level | Location | What it verifies |
|---|---|---|
| Unit tests | `server/tests/*.test.ts` (excluding workers/remote) | Search, ranking, validation, retries, races, fencing, DR, benchmark metrics |
| Local integration (SQLite) | `TestD1` using `node:sqlite` + real migrations | D1 schema, FTS5 triggers, import/export, full sync flow with in-memory fakes |
| Adapter contract tests | `tests/integration.test.ts` | Workers AI and Vectorize adapter shapes, batching, validation, timeouts |
| Local Workers runtime | `npm run test:workers` (`tests/workers/runtime-check.mjs`) | Wrangler bundle + Miniflare/workerd: real D1/FTS5 migrations, MCP handler, Bearer auth, admin separation, feature flag/fallback, validation, `ctx.waitUntil` auto-sync, `scheduled()` cron recovery, rebuild cooldown. AI/Vectorize are injected fakes inside the wrapper: this is **not** a real Cloudflare check |
| Remote staging integration (opt-in) | `server/tests/remote/staging.test.ts` | Real Cloudflare staging: auth, admin tool visibility, synthetic write/search/delete, scope isolation. Skipped unless explicitly enabled |
| Real benchmark (opt-in) | `scripts/benchmark-staging.mjs` | Real BGE-M3 retrieval quality, threshold sweep, latency, index lag |
| End-to-end | Manual Freebuff chat | Skill + Account Instructions + MCP integration, not automated |

### Staging validation procedure (pending authorization)

1. Create a separate staging Worker, D1 database and Vectorize index (never reuse production).
2. Apply migrations `0001`–`0006`, deploy, set `MCP_TOKEN` and `MCP_ADMIN_TOKEN` secrets. Keep `observability` disabled or redact logs; never use real memories in staging.
3. Run:

```bash
cd server
BUFFYMIND_RUN_REMOTE_TESTS=1 \
BUFFYMIND_STAGING_URL="https://<staging-worker>/mcp" \
BUFFYMIND_STAGING_TOKEN="<staging MCP_TOKEN>" \
BUFFYMIND_STAGING_ADMIN_TOKEN="<staging MCP_ADMIN_TOKEN>" \
BUFFYMIND_STAGING_TEST_HYBRID=1 \
npx vitest run tests/remote/staging.test.ts

BUFFYMIND_RUN_STAGING_BENCHMARK=1 \
BUFFYMIND_STAGING_URL="https://<staging-worker>/mcp" \
BUFFYMIND_STAGING_TOKEN="<staging MCP_TOKEN>" \
BUFFYMIND_STAGING_ADMIN_TOKEN="<staging MCP_ADMIN_TOKEN>" \
node ../scripts/benchmark-staging.mjs --json staging-benchmark-report.json
```

4. For the threshold sweep, repeat the benchmark after changing `SEMANTIC_MIN_SCORE` on staging (for example 0.35, 0.45, 0.50) and compare the evaluation-split report.
5. Verify cron events in the Cloudflare dashboard and D1 rows read/written, CPU time, Workers AI neurons and Vectorize queried dimensions.
6. Rollback: `npx wrangler rollback` (code), set `SEMANTIC_SEARCH_ENABLED="false"` (keyword-only), or restore `EMBEDDING_MODEL` and rebuild. Never drop D1 tables without a JSONL backup.

## Production readiness

Local verification is complete (typecheck, unit/integration/CLI tests, local Workers runtime check). The v1.1.0 code also passed the opt-in staging validation on isolated Cloudflare resources: real BGE-M3 benchmark with 30 negative calibration queries at `SEMANTIC_MIN_SCORE=0.50`, Vectorize visibility delay measurement, physical deletion via `getByIds`, and tombstone reconciliation. Production deployment and release remain pending explicit approval.

## Security and privacy notes

- Embeddings are generated by Cloudflare Workers AI infrastructure; vectors are stored in Cloudflare Vectorize; full memory text remains in D1. The BGE-M3 model page lists zero data retention.
- Secrets (`MCP_TOKEN`, `MCP_ADMIN_TOKEN`) stay out of repository files and logs. CLI never prints tokens.
- Memory text is never included in Vectorize metadata, queue error fields, index status or logs.
- Scope filtering is enforced in Vectorize namespaces, metadata validation and D1 verification.
