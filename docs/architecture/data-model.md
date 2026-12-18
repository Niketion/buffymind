# Data model

BuffyMind uses a knowledge graph compatible with `@modelcontextprotocol/server-memory`: entities with observations and relations between entities. Data is stored in Cloudflare D1 through the binding `DB`. D1 is the single source of truth; FTS5 and vector indexes are derived indexes.

## D1 tables

Migration: `server/migrations/0001_init.sql`.

### `entities`

| Column | Type | Notes |
|---|---|---|
| `scope` | TEXT NOT NULL | `personal`, `professional` or `project` (CHECK) |
| `name` | TEXT NOT NULL | entity name |
| `entity_type` | TEXT NOT NULL | type, for example `person`, `technology` |
| `created_at` | TEXT NOT NULL | ISO 8601 |
| `updated_at` | TEXT NOT NULL | ISO 8601, updated when observations change |

Primary key: `(scope, name)`. The same name can exist in different scopes without collision.

### `observations`

| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | stable observation ID; also vector ID suffix (`obs-<id>`) |
| `scope` | TEXT NOT NULL | |
| `entity_name` | TEXT NOT NULL | |
| `content` | TEXT NOT NULL | observation text |
| `created_at` | TEXT NOT NULL | ISO 8601 |

Unique constraint: `UNIQUE (scope, entity_name, content)` for deduplication. Foreign key `(scope, entity_name)` to `entities(scope, name)` with `ON DELETE CASCADE`. Index `idx_observations_entity (scope, entity_name)`.

### `relations`

| Column | Type | Notes |
|---|---|---|
| `scope` | TEXT NOT NULL | |
| `from_name` | TEXT NOT NULL | source entity |
| `to_name` | TEXT NOT NULL | target entity |
| `relation_type` | TEXT NOT NULL | for example `uses`, `works_on` |
| `created_at` | TEXT NOT NULL | ISO 8601 |

Primary key: `(scope, from_name, to_name, relation_type)`. Foreign keys to `entities` for both ends with `ON DELETE CASCADE`. Index `idx_relations_scope (scope)`.

Migrations `server/migrations/0002_hybrid_search.sql` and `0003_hardening.sql` add the derived indexes, sync state and metadata:

### `observations_fts` (FTS5 virtual table)

External-content FTS5 table over `observations`:

```sql
CREATE VIRTUAL TABLE observations_fts USING fts5(
  entity_name,
  content,
  content='observations',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);
```

Triggers `observations_ai`, `observations_ad`, `observations_au` keep FTS5 synchronized on insert, delete and update of `content`, `entity_name`, `scope`. The migration rebuilds the index for existing rows.

### `observation_vectors`

| Column | Type | Notes |
|---|---|---|
| `observation_id` | INTEGER PRIMARY KEY | matches `observations.id` |
| `scope` | TEXT NOT NULL | CHECK scope enum |
| `vector_id` | TEXT NOT NULL UNIQUE | `obs-<observation_id>` |
| `model` | TEXT NOT NULL | embedding model ID/version |
| `dimensions` | INTEGER NOT NULL | vector dimensions |
| `content_hash` | TEXT NOT NULL | SHA-256 of `<schema version>\n<embedding text>` |
| `schema_version` | TEXT NOT NULL DEFAULT 'v1' | embedding schema version (added by `0003_hardening.sql`) |
| `indexed_at` | TEXT NOT NULL | ISO 8601, when the upsert was accepted and state recorded |

Used to skip redundant re-embeddings, reject stale vectors during search, and track the active model/dimensions/schema per observation. Search accepts a vector only if `scope`, `model`, `dimensions`, `schema_version` and `content_hash` match the current observation.

### `vector_outbox`

| Column | Type | Notes |
|---|---|---|
| `observation_id` | INTEGER PRIMARY KEY | one pending upsert per observation |
| `scope` | TEXT NOT NULL | |
| `attempts` | INTEGER NOT NULL DEFAULT 0 | retry counter |
| `last_error` | TEXT | sanitized, truncated error (never memory text) |
| `claim_token` | TEXT | lease token for concurrent sync workers (fencing) |
| `locked_until` | TEXT | lease expiry or retry backoff time (ISO 8601) |
| `exhausted_at` | TEXT | set when `attempts >= SYNC_MAX_ATTEMPTS`; row is kept and shown in status (added by `0003_hardening.sql`) |
| `created_at`, `updated_at` | TEXT NOT NULL | ISO 8601 |

Indexes on `(locked_until, observation_id)` and `scope`, plus an exhaustion lookup index from `0003`.

### `vector_delete_queue`

| Column | Type | Notes |
|---|---|---|
| `vector_id` | TEXT PRIMARY KEY | `obs-<observation_id>` |
| `scope` | TEXT NOT NULL | |
| `attempts`, `last_error`, `claim_token`, `locked_until`, `exhausted_at`, `created_at`, `updated_at` | same as outbox | |

Indexes on `(locked_until, vector_id)` and `scope`.

### `index_meta` (migration `0003_hardening.sql`)

Key/value table used for maintenance metadata: `last_sync_at`, `last_indexed_at` (global) and `rebuild:<scope>` timestamps for rebuild cooldown. No memory text is stored.

Triggers on `observations` write to these queues in the same D1 transaction:

- insert: FTS insert + enqueue upsert (`ON CONFLICT` updates timestamp).
- delete: FTS delete + remove pending upsert + delete vector state + enqueue vector delete (attempts/lease reset).
- update: FTS reindex + invalidate vector state + enqueue upsert (reset attempts/lease/exhaustion).

Queue rows are processed with claim tokens and leases (default 60 s). Retries use exponential backoff with jitter; rows that reach `SYNC_MAX_ATTEMPTS` are marked exhausted, kept in D1 and retried only on explicit `sync_index { retryExhausted: true }` (or rebuild).

The migration enqueues every existing observation for backfill.

## Entities, observations and relations

- An entity is identified by `scope` + `name`; it has an `entityType` and a list of observations.
- Observations are separate rows ordered by `id` and returned in insertion order.
- A relation links two entities in the same scope. `create_relations` ignores relations with missing entities or duplicates.
- `delete_entities` explicitly deletes related relations, observations and entities in the same batch.

## Scopes

| Scope | Use |
|---|---|
| `personal` | preferences, profile, habits, personal goals |
| `professional` | work, role, skills, colleagues, clients |
| `project` | projects, technical decisions, work status |

- Write tools use `scope: "personal"` when omitted.
- Read tools (`read_graph`, `search_nodes`, `open_nodes`, `search_memory`, `index_status`) read all scopes when `scope` is omitted; with `scope` they filter one scope.
- `export_memory` and `import_memory` use `personal` when omitted.
- Relations cannot link entities from different scopes.
- Vectorize namespaces are per scope; semantic results are filtered by scope in metadata (ID, scope, model, content hash) and verified again in D1 (existence, scope, active model/dimensions/schema/hash).

## Deduplication

- `create_entities`: existing entity names in the scope are skipped (no observation is added). Duplicates inside the request are merged.
- `add_observations`: observations already present (same scope, entity, content) are skipped; duplicates inside the request are also removed.
- `create_relations`: key `(scope, from, to, relationType)`; duplicates are skipped.
- `import_memory` with `merge`: upserts the entity type, uses `INSERT OR IGNORE` for observations and relations; relations are inserted only when both entities exist in the scope.
- Vector IDs are derived from the observation ID, so reindexing overwrites vectors in place. Identical embedding texts inside a sync batch use one embedding call; already indexed observations with matching model/dimensions/scope/schema/hash are skipped.

## Atomic updates

- D1 `db.batch()` runs all statements in one transaction: if one fails, no change is applied.
- `create_entities`, `add_observations`, `delete_*`, `create_relations`, `import_memory` and the sync worker's state updates build one batch.
- Triggers update FTS5 and the vector queues atomically with `observations` changes.
- D1 and Vectorize are not part of a distributed transaction: D1 is authoritative, the outbox is persistent with leases/fencing, Vectorize is eventually consistent, and search verifies every semantic result against D1. No distributed atomicity or exactly-once claim is made.
- To correct a fact: `add_observations` with the new text, then `delete_observations` on the old text. For a relation: `delete_relations`, then `create_relations`.
- Reads and searches do not modify data. `index_status` is read-only; `sync_index` modifies only derived index state and queues.

## Search

- `search_nodes` (unchanged): case-insensitive `LIKE` query on entity name/type, observation content and relation type.
- `search_memory` keyword mode: FTS5 `MATCH` with quoted OR terms, `bm25()` ranking, scope filter in SQL. Returns observation-level results.
- `search_memory` semantic mode: query embedding from Workers AI, Vectorize cosine similarity query per scope namespace, D1 lookup by observation ID with entity join and verification of scope, content hash and active model/dimensions/schema.
- `search_memory` hybrid mode: RRF fusion of keyword and semantic result lists, deduplicated by observation ID; keyword fallback when semantic is disabled or unavailable.
- `export_memory` / `import_memory` JSONL format is unchanged (no scope, vector or ranking fields).
- `open_nodes` filters by exact names; `read_graph` reads the whole graph of one scope or all scopes.

## JSONL import and export

- `export_memory` produces JSONL lines in the `@modelcontextprotocol/server-memory` format:
  - `{"type":"entity","name":"...","entityType":"...","observations":["..."]}`
  - `{"type":"relation","from":"...","to":"...","relationType":"..."}`
- `import_memory` accepts the same format. Empty lines are skipped; invalid lines or lines with missing fields increase `skippedLines`.
- `mode: "merge"` (default) merges and deduplicates without deleting data.
- `mode: "replace"` first deletes relations, observations and entities of the selected scope, then imports. Deletes and inserts enqueue vector sync work automatically.
- The format has no scope field: the scope is a tool parameter.
- Cloudflare D1 does not support SQL export for databases containing virtual tables; use BuffyMind JSONL export/backup or recreate `observations_fts` around a D1 export (see [Hybrid search](hybrid-search.md#backup-disaster-recovery-and-rollback)).

Details and examples: [JSONL format](../reference/jsonl-format.md), [MCP tools](../reference/mcp-tools.md) and [Hybrid search](hybrid-search.md).
