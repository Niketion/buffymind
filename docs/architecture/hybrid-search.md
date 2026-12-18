# Hybrid Search Architecture

BuffyMind keeps Cloudflare D1 as the authoritative store and runs a hybrid retrieval engine on top of it:
- **Keyword**: D1 SQLite FTS5 (`observations_fts`) with BM25 ranking.
- **Semantic**: Workers AI `@cf/baai/bge-m3` (1024-dimensional embeddings) + Cloudflare Vectorize (`cosine` metric).
- **Hybrid (default)**: Parallel keyword + semantic retrieval, multi-token keyword gating, and Reciprocal Rank Fusion (`k = 60`).

For setup, migration, CLI backfill, tuning, and staging runbooks, see [Guide 19: Hybrid search operations](../guides/19-hybrid-search.md).

## Search Modes and Ranking

### Keyword (`mode: "keyword"`)

1. Extracts tokens matching `/[\p{L}\p{N}]+(?:[._\-/][\p{L}\p{N}]+)*/gu`, drops single-character tokens and a bilingual Italian/English stopword list, deduplicates, quotes each term, and joins them with `OR`.
2. Queries `observations_fts` with bound SQL parameters and optional `scope` filter.
3. Ranks by SQLite `bm25()` ascending and exposes `score = -bm25` (higher is better; not a probability).

### Semantic (`mode: "semantic"`)

1. Embeds the query (truncated to 2,000 chars) via Workers AI (`EMBEDDING_TIMEOUT_MS`, default 8,000 ms).
2. Queries Vectorize once per requested scope namespace (1 query if `scope` is set, up to 3 in parallel if omitted) with `topK = min(50, max(limit * 4, 10))`, `returnMetadata: "all"`, and `VECTORIZE_TIMEOUT_MS` (default 5,000 ms).
3. Drops matches below `SEMANTIC_MIN_SCORE` (default `0.50`) or with invalid metadata (`observationId`, `vectorId`, `scope`, `model`, `contentHash`).
4. Fetches candidate observations and `observation_vectors` rows from D1 by primary key.
5. **D1 verification**: accepts a candidate only if the observation still exists in D1, `scope` matches, `observation_vectors` matches the active `model`, `dimensions`, `schema_version`, and `content_hash`, and the Vectorize metadata `contentHash` matches the freshly computed SHA-256 of `<schema_version>\n<entityName> (<entityType>)\n<content>`.

If semantic search is disabled or fails (embedding or Vectorize timeout/error), `mode: "semantic"` throws an error.

### Hybrid (`mode: "hybrid"`, default)

1. Runs keyword and semantic search in parallel.
2. **Automatic fallback**: if semantic bindings are missing, disabled (`SEMANTIC_SEARCH_ENABLED=false`), or the semantic call fails, returns keyword results with `usedMode: "keyword"`, `fallback: true`, and `fallbackReason` (`"semantic_disabled"` or `"semantic_unavailable"`).
3. **Multi-token keyword gating**: before fusion, if the query has 2 or more significant terms (`terms.length >= 2`), a keyword candidate is kept only if `${entityName} ${content}` matches:
   - at least 2 distinct significant query terms, OR
   - at least 1 identifier term (contains `.`, `_`, `-`, `/`, a digit, `camelCase`, or all-caps of length >= 2).
   Single-token queries, exact identifiers, pure `keyword` mode, and keyword fallback bypass this gate. This prevents a single common word in an `OR` FTS5 query from injecting false positives when semantic search returns nothing or from outranking a strong semantic match.
4. **RRF fusion**: merges the gated keyword list and semantic list by `observationId` using `score = sum(1 / (60 + rank))` (1-based ranks). Ties break by keyword rank, then semantic rank, then `observationId`.

## Embedding Contract and Versioning

Each observation produces one vector:
- **Input text**: `<entityName> (<entityType>)\n<content>`, truncated to 8,000 characters. Raw text stays in D1 and is never placed in Vectorize metadata.
- **Vector ID**: `obs-<observation_id>` (stable D1 autoincrement ID; reindexing overwrites in place).
- **Namespace**: `scope` (`personal`, `professional`, or `project`).
- **Metadata**: `{ observationId, scope, model, contentHash }` only.
- **Content hash**: SHA-256 of `<EMBEDDING_SCHEMA_VERSION>\n<embedding_text>` (`EMBEDDING_SCHEMA_VERSION = "v1"`).

Changing `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`, or `EMBEDDING_SCHEMA_VERSION` never mixes vectors across generations: semantic search only accepts vectors matching the active tuple, `index_status.incompatibleVectors` counts stale rows, and `reconcileVectorState()` (or `sync_index { rebuild: true }`) re-enqueues them. Changing dimensions requires creating a new Vectorize index because Vectorize index dimensions are immutable.

## Asynchronous Synchronization and Consistency

D1 and Vectorize do not share a distributed transaction. BuffyMind guarantees:

| Property | Behavior |
| --- | --- |
| Write + FTS5 + queue enqueue | Atomic in one D1 transaction via SQLite triggers (`0002`, `0005`, `0006`). |
| Keyword visibility | Immediate after D1 commit. |
| Deleted observations | Never returned by keyword or semantic search (verified against D1). |
| Stale vectors | Rejected at query time by D1 `contentHash`, `model`, `dimensions`, and `schema_version` checks. |
| Vectorize visibility lag | Eventually consistent. Observed staging lag is 80 to 180 seconds; `VECTORIZE_VISIBILITY_WINDOW_MS` defaults to `180000` (180 s) and drives `index_status.pendingVisibility`. |

### Queue Processing (`server/src/indexing/sync.ts`)

Write tools schedule one bounded sync batch (`SYNC_BATCH_SIZE`, default 10) via `ctx.waitUntil()`. The Cron Trigger (`*/5 * * * *`) runs `reconcileVectorState()` (up to `CRON_BATCH_SIZE * 2`) and `processVectorSync()` (`CRON_BATCH_SIZE`, default 10 upserts, 100 deletes).

1. **Leases and fencing**: claiming rows assigns a random `claim_token` and a 60-second `locked_until` lease in one D1 batch. Before committing `observation_vectors`, the worker checks that the claim still holds and the observation still exists with the same content hash; if another update or delete raced it, the worker invalidates `observation_vectors` and re-enqueues an upsert or delete.
2. **Order**: deletes first, then tombstones, then upserts. Identical texts in the same batch share one Workers AI embedding call.
3. **Retries and exhaustion**: failures increment `attempts`, store a sanitized `last_error`, and back off exponentially (`base 30 s`, `max 15 min`, multiplicative jitter in `[0.8, 1.0]`). At `SYNC_MAX_ATTEMPTS` (default 8), the row is marked `exhausted_at` instead of being dropped. `index_status` reports `state: "degraded"` until cleared via `sync_index { retryExhausted: true }`, a rebuild, or a real update to the observation (trigger `0005`).
4. **Tombstones and double `getByIds` confirmation (`0004`)**: if a Vectorize upsert times out at the Worker boundary (`UncertainVectorMutationError`), the worker cannot know whether Vectorize accepted the mutation asynchronously. It writes a row to `vector_tombstones` and attaches a best-effort handler to mark `settled_at` when the late promise resolves. Subsequent sync runs check Vectorize with `getByIds`:
   - If the vector appears and the observation no longer exists (or its hash changed), the worker deletes it from Vectorize.
   - If the vector is absent, a tombstone is closed only after **2 consecutive `getByIds` absence confirmations** (`tombstoneConfirmations = 2`) AND either the late promise has settled (`settled_at IS NOT NULL`) OR the tombstone has outlived `max(15 min, visibilityWindowMs)`. This prevents closing a tombstone prematurely during the 90 to 180 s Vectorize visibility window.

### Atomic Rebuild Cooldown (`server/src/indexing/reindex.ts`)

`sync_index { rebuild: true }` is rate-limited by `REBUILD_COOLDOWN_MS` (default 600,000 ms / 10 minutes) using a single atomic SQL statement in `index_meta`:
- A scoped rebuild checks `last_rebuild:all` and `last_rebuild:<scope>`, and writes `last_rebuild:<scope>`.
- A global rebuild checks all four keys (`all`, `personal`, `professional`, `project`) and writes all four keys.

This prevents overlapping scoped and global rebuilds from bypassing cooldowns under concurrency.

## Benchmark Calibration (v1.1.0)

Dataset: `server/tests/eval/benchmark-dataset.json` (50 synthetic observations, 136 bilingual IT/EN queries: 36 calibration, 100 evaluation).

On 18 December 2026, the real staging benchmark (`scripts/benchmark-staging.mjs`) against `@cf/baai/bge-m3` + Cloudflare Vectorize with `SEMANTIC_MIN_SCORE=0.50` measured:
- **Evaluation split (hybrid)**: P@1 `0.860`, R@5 `0.884`, NDCG@5 `0.875`, FPR `0.000`, scope violations `0`.
- **Calibration split**: FPR `0.133` (4/30 negative queries), scope violations `0`.
- **Observed Vectorize lag**: ~82 s visibility lag after upsert, ~88 s physical deletion lag via `getByIds`, `pendingVisibility` cleared at ~185 s (180 s window), tombstone reconciliation returned all queues to 0.

Local unit/integration tests (`npm test`, `npm run test:workers`) use deterministic fake embeddings and vector indexes to test fusion, gating, fencing, tombstones, and disaster recovery without calling Cloudflare APIs.

## Free Plan Resource Profile

| Service | Free Plan Allowance | BuffyMind Usage |
| --- | --- | --- |
| Workers | 100k req/day, 10 ms CPU/run, 50 subrequests, 5 Cron Triggers/account | Bounded batches (`SYNC_BATCH_SIZE=10`, `CRON_BATCH_SIZE=10`); 1 Cron Trigger (`*/5 * * * *`). |
| D1 | 5M reads/day, 100k writes/day, 5 GB | Graph tables, FTS5, and sync queues; indexed queries only. |
| Workers AI | 10k Neurons/day shared (`bge-m3`: 1,075 Neurons / 1M input tokens) | Short query and observation embeddings; duplicate texts batched. |
| Vectorize | 5M stored vector dimensions/month (~4,882 vectors at 1024 dims), 30M queried dims/month | 1 query per scoped search; up to 3 queries when `scope` is omitted. |

Passing `scope` on `search_memory` cuts Vectorize queried dimensions by up to 3x compared to unscoped queries.
