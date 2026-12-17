# Data model

BuffyMind uses a knowledge graph compatible with `@modelcontextprotocol/server-memory`: entities with observations and relations between entities. Data is stored in Cloudflare D1 through the binding `DB`.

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
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | |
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
- Read tools (`read_graph`, `search_nodes`, `open_nodes`) read all scopes when `scope` is omitted; with `scope` they filter one scope.
- `export_memory` and `import_memory` use `personal` when omitted.
- Relations cannot link entities from different scopes.

## Deduplication

- `create_entities`: existing entity names in the scope are skipped (no observation is added). Duplicates inside the request are merged.
- `add_observations`: observations already present (same scope, entity, content) are skipped; duplicates inside the request are also removed.
- `create_relations`: key `(scope, from, to, relationType)`; duplicates are skipped.
- `import_memory` with `merge`: upserts the entity type, uses `INSERT OR IGNORE` for observations and relations; relations are inserted only when both entities exist in the scope.

## Atomic updates

- D1 `db.batch()` runs all statements in one transaction: if one fails, no change is applied.
- `create_entities`, `add_observations`, `delete_*`, `create_relations` and `import_memory` build one batch.
- To correct a fact: `add_observations` with the new text, then `delete_observations` on the old text. For a relation: `delete_relations`, then `create_relations`.
- Reads and searches do not modify data.

## Search

`search_nodes` runs a case-insensitive `LIKE` SQL query on:

- entity name and type;
- observation content of the entity;
- relation type where the entity is involved.

It returns matching entities and relations between returned entities (both ends present). `open_nodes` filters by exact names. `read_graph` reads the whole graph of one scope or of all scopes.

## JSONL import and export

- `export_memory` produces JSONL lines in the `@modelcontextprotocol/server-memory` format:
  - `{"type":"entity","name":"...","entityType":"...","observations":["..."]}`
  - `{"type":"relation","from":"...","to":"...","relationType":"..."}`
- `import_memory` accepts the same format. Empty lines are skipped; invalid lines or lines with missing fields increase `skippedLines`.
- `mode: "merge"` (default) merges and deduplicates without deleting data.
- `mode: "replace"` first deletes relations, observations and entities of the selected scope, then imports.
- The format has no scope field: the scope is a tool parameter.

Details and examples: [JSONL format](../reference/jsonl-format.md) and [MCP tools](../reference/mcp-tools.md).
