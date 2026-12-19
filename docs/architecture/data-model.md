# Data Model

BuffyMind stores a `@modelcontextprotocol/server-memory`-compatible knowledge graph in Cloudflare D1 (`DB` binding). D1 is the single source of truth; `observations_fts` and Vectorize are derived indexes.

## Migrations (`0001` to `0006`)

| Migration | Purpose |
| --- | --- |
| `0001_init.sql` | Core graph tables (`entities`, `observations`, `relations`) and lookup indexes. |
| `0002_hybrid_search.sql` | `observations_fts` virtual table, `observation_vectors`, `vector_outbox`, `vector_delete_queue`, sync triggers, and initial backfill. |
| `0003_hardening.sql` | Additive: `schema_version` on `observation_vectors`, `exhausted_at` + indexes on sync queues, `index_meta` key/value table. |
| `0004_vector_tombstones.sql` | Additive: `vector_tombstones` table and indexes for uncertain vector mutations. |
| `0005_retry_reset_trigger.sql` | Replaces `observations_au` so real observation updates reset `exhausted_at` and retry counters. |
| `0006_entity_type_reindex.sql` | Adds `entities_au_type` trigger to invalidate vectors and re-enqueue observations when `entities.entity_type` changes. |

Migrations `0003` through `0006` are additive or trigger-only: no core graph columns or rows are dropped.

## Core Graph Tables

### `entities`

| Column | Type | Notes |
| --- | --- | --- |
| `scope` | `TEXT NOT NULL` | `CHECK (scope IN ('personal', 'professional', 'project'))` |
| `name` | `TEXT NOT NULL` | Primary key with `scope` |
| `entity_type` | `TEXT NOT NULL` | Category (for example `person`, `technology`) |
| `created_at` | `TEXT NOT NULL` | ISO 8601 |
| `updated_at` | `TEXT NOT NULL` | ISO 8601 |

Primary key: `(scope, name)`. Identical entity names in different scopes do not collide.

### `observations`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | Stable ID; vector ID is `obs-<id>` |
| `scope` | `TEXT NOT NULL` | Foreign key part |
| `entity_name` | `TEXT NOT NULL` | Foreign key part |
| `content` | `TEXT NOT NULL` | Observation text |
| `created_at` | `TEXT NOT NULL` | ISO 8601 |

Constraints: `UNIQUE (scope, entity_name, content)`, `FOREIGN KEY (scope, entity_name) REFERENCES entities (scope, name) ON DELETE CASCADE`. Index: `idx_observations_entity (scope, entity_name)`.

### `relations`

| Column | Type | Notes |
| --- | --- | --- |
| `scope` | `TEXT NOT NULL` | Must match both endpoints |
| `from_name` | `TEXT NOT NULL` | Source entity |
| `to_name` | `TEXT NOT NULL` | Target entity |
| `relation_type` | `TEXT NOT NULL` | Edge label (for example `uses`) |
| `created_at` | `TEXT NOT NULL` | ISO 8601 |

Primary key: `(scope, from_name, to_name, relation_type)`. Foreign keys to `entities` on both ends with `ON DELETE CASCADE`. Index: `idx_relations_scope (scope)`. Relations cannot cross scopes.

## Derived Indexes and Sync Tables

### `observations_fts`

External-content FTS5 virtual table over `observations`:

```sql
CREATE VIRTUAL TABLE IF NOT EXISTS observations_fts USING fts5(
  entity_name,
  content,
  content='observations',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);
```

### `observation_vectors`

Tracks the last Vectorize upsert accepted for each observation:

| Column | Type | Notes |
| --- | --- | --- |
| `observation_id` | `INTEGER PRIMARY KEY` | Matches `observations.id` |
| `scope` | `TEXT NOT NULL` | Scope enum |
| `vector_id` | `TEXT NOT NULL UNIQUE` | `obs-<observation_id>` |
| `model` | `TEXT NOT NULL` | Embedding model ID |
| `dimensions` | `INTEGER NOT NULL` | Vector dimensionality |
| `content_hash` | `TEXT NOT NULL` | SHA-256 of `<schema_version>\n<embedding_text>` |
| `schema_version` | `TEXT NOT NULL DEFAULT 'v1'` | Embedding text contract version |
| `indexed_at` | `TEXT NOT NULL` | ISO 8601 timestamp when upsert was accepted |

### `vector_outbox` and `vector_delete_queue`

Persistent queues for pending vector upserts (`observation_id` PK) and deletes (`vector_id` PK). Both store `scope`, `attempts`, `last_error` (sanitized, never memory text), `claim_token`, `locked_until`, `exhausted_at`, `created_at`, and `updated_at`.

### `vector_tombstones`

Tracks vector mutations with uncertain outcome (for example a Worker-side timeout during a Vectorize upsert where Vectorize may still commit the write later):

| Column | Type | Notes |
| --- | --- | --- |
| `vector_id` | `TEXT PRIMARY KEY` | `obs-<observation_id>` |
| `scope` | `TEXT NOT NULL` | Scope enum |
| `observation_id` | `INTEGER` | Optional source observation ID |
| `content_hash` | `TEXT` | Expected hash of the uncertain write |
| `attempts` | `INTEGER NOT NULL DEFAULT 0` | Verification attempts |
| `confirmations` | `INTEGER NOT NULL DEFAULT 0` | Consecutive `getByIds` absence confirmations |
| `claim_token`, `locked_until`, `last_error` | `TEXT` | Lease and error tracking |
| `settled_at` | `TEXT` | Set when a late in-flight promise settles |
| `verify_after` | `TEXT NOT NULL` | Earliest time for next verification |
| `created_at`, `updated_at` | `TEXT NOT NULL` | ISO 8601 |

### `index_meta`

Key/value operational metadata (`key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL`):
- `last_sync_at`: ISO timestamp of the last sync run.
- `last_rebuild:all`, `last_rebuild:personal`, `last_rebuild:professional`, `last_rebuild:project`: atomic rebuild cooldown timestamps.

## Trigger Behavior

All triggers execute inside the same D1 transaction as the write:
- `observations_ai` (`AFTER INSERT`): inserts into `observations_fts` and enqueues `vector_outbox`.
- `observations_ad` (`AFTER DELETE`): deletes from `observations_fts`, `vector_outbox`, and `observation_vectors`; enqueues `vector_delete_queue` (`obs-<id>`).
- `observations_au` (`AFTER UPDATE OF content, entity_name, scope`, migration `0005`): fires only when values actually change; updates `observations_fts`, deletes `observation_vectors`, and resets `vector_outbox` (`attempts=0`, `exhausted_at=NULL`, lease cleared).
- `entities_au_type` (`AFTER UPDATE OF entity_type`, migration `0006`): fires only when `entity_type` changes (for example during a JSONL merge import); invalidates `observation_vectors` and re-enqueues all observations of that entity into `vector_outbox`.

## Scopes, Deduplication, and Atomicity

- **Scope defaults**: Writes (`create_*`, `add_*`, `delete_*`, `import_memory`) and `export_memory` default to `personal`. Read tools (`read_graph`, `search_nodes`, `open_nodes`, `search_memory`) and admin tools (`index_status`, `sync_index`) cover all scopes when `scope` is omitted.
- **Deduplication**: `create_entities` skips existing entity names in the scope and merges duplicates within the same request. `add_observations` skips duplicates via `UNIQUE (scope, entity_name, content)`. `create_relations` ignores duplicates and missing endpoints.
- **Atomic writes**: Multi-statement writes run inside `db.batch()`. D1 and Vectorize do not share a distributed transaction; D1 is authoritative and Vectorize is updated asynchronously.
- **JSONL replacement**: `import_memory` in `replace` mode parses and validates the full payload before queuing any statement. Scope deletes and inserts, plus trigger-driven FTS5 and vector queue/tombstone bookkeeping, run in one `db.batch()` transaction. Validation or execution failure rolls back the target scope and leaves other scopes unchanged. Merge mode remains non-destructive and skips invalid or dangling records.
- **D1 SQL export caveat**: Cloudflare D1 SQL export fails on databases containing FTS5 virtual tables. Use BuffyMind JSONL exports (`export_memory` or `scripts/buffymind.mjs export-all`) for backups, or drop and recreate `observations_fts` around a raw D1 export.

See [Hybrid search architecture](hybrid-search.md), [JSONL format](../reference/jsonl-format.md), and [MCP tools](../reference/mcp-tools.md).
