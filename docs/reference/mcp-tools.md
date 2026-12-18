# MCP tools

Endpoint: `POST /mcp` with header `Authorization: Bearer <MCP_TOKEN>`. Transport: stateless MCP Streamable HTTP.

`MCP_TOKEN` grants the ordinary memory tools. Administrative tools (`index_status`, `sync_index`) require a separate `Authorization: Bearer <MCP_ADMIN_TOKEN>` (recommended) or `ADMIN_TOOLS_ENABLED="true"` for a single-token deployment. With the ordinary token those tools are not registered.

Input limits: arrays ≤ 100 items per call, entity/relation names ≤ 200 chars, entity types/relations ≤ 100 chars, observation contents ≤ 8,000 chars, JSONL payload ≤ 1,000,000 chars, search query ≤ 500 chars, search limit 1–20.

All tools accept the optional parameter `scope`: `"personal" | "professional" | "project"`.

- For write tools the default is `personal`.
- For read tools (`read_graph`, `search_nodes`, `open_nodes`, `search_memory`, `index_status`) omitting `scope` means all scopes.
- For `export_memory` and `import_memory` the default is `personal`.

Each result is text content (`content[0].text`) with JSON or a confirmation string.

## Search tools

### `search_memory`

Hybrid memory search over **observations** (not whole entities). Returns only relevant observations with their entity, scope, rank, relevance score and retrieval method.

Input:

```json
{
  "query": "dove sono salvati i dati del progetto?",
  "scope": "project",
  "mode": "hybrid",
  "limit": 5
}
```

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `query` | string | yes | — | Trimmed non-empty, max 500 characters; natural language or technical terms |
| `scope` | enum | no | all scopes | `personal`, `professional`, `project` |
| `mode` | enum | no | `hybrid` | `keyword`, `semantic`, `hybrid` |
| `limit` | integer | no | `5` | 1–20 |

Output:

```json
{
  "query": "dove sono salvati i dati del progetto?",
  "scope": "project",
  "requestedMode": "hybrid",
  "usedMode": "hybrid",
  "fallback": false,
  "results": [
    {
      "observationId": 12,
      "content": "Il progetto usa PostgreSQL come database relazionale.",
      "entityName": "BuffyMind",
      "entityType": "project",
      "scope": "project",
      "rank": 1,
      "score": 0.0325,
      "retrieval": "hybrid",
      "matches": {
        "keyword": { "rank": 2, "score": 1.87 },
        "semantic": { "rank": 1, "score": 0.71 }
      }
    }
  ]
}
```

- `keyword` mode: FTS5 + BM25. `score` is inverted BM25 (higher is better).
- `semantic` mode: Workers AI query embedding + Vectorize cosine similarity + D1 verification. `score` is cosine similarity.
- `hybrid` mode: RRF (`Σ 1/(60 + rank)`) over both lists. `score` is the RRF score.
- Scores are relevance rankings, **not probabilities**.
- In `hybrid` mode, if semantic search is unavailable or times out, the response has `usedMode: "keyword"`, `fallback: true`, `fallbackReason: "semantic_unavailable"` (or `"semantic_disabled"` without bindings/flag) and items with `retrieval: "keyword"`.
- In explicit `semantic` mode, an unavailable service returns an MCP tool error (`Semantic search unavailable: ...`); use `hybrid` or `keyword` instead.
- Without any relevant results, `results` is an empty array.
- `observationId` is the stable D1 observation ID. `search_nodes` and `open_nodes` keep their existing behavior for identifying entities to edit.

### `search_nodes`

Searches entities by name, type, observations and relation type (unchanged behavior).

```json
{ "query": "PostgreSQL", "scope": "project" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

### `open_nodes`

Opens known entities by exact name with their observations and relations between them.

```json
{ "names": ["User profile", "PostgreSQL"], "scope": "personal" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

### `read_graph`

Reads the graph. Use it only when `search_memory`, `search_nodes` and `open_nodes` are not enough.

```json
{ "scope": "professional" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

`Entity` shape: `{ "name": "...", "entityType": "...", "observations": ["..."], "scope": "..." }`.
`Relation` shape: `{ "from": "...", "to": "...", "relationType": "...", "scope": "..." }`.

## Write tools

### `create_entities`

Creates entities with initial observations. Entity names already present in the scope are skipped.

```json
{
  "scope": "personal",
  "entities": [
    {
      "name": "User profile",
      "entityType": "person",
      "observations": ["Backend developer.", "Prefers short answers."]
    }
  ]
}
```

Output:

```json
{ "scope": "personal", "created": [{ "name": "User profile", "entityType": "person", "observations": ["..."], "scope": "personal" }] }
```

### `add_observations`

Adds observations to existing entities. Missing entities and duplicate observations are skipped.

```json
{
  "scope": "personal",
  "observations": [
    { "entityName": "User profile", "contents": ["Prefers PostgreSQL (17 December 2026)."] }
  ]
}
```

Output:

```json
{ "scope": "personal", "results": [{ "entityName": "User profile", "addedObservations": ["Prefers PostgreSQL (17 December 2026)."] }] }
```

### `create_relations`

Creates relations between existing entities in the same scope. Duplicates and missing entities are skipped.

```json
{
  "scope": "project",
  "relations": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "uses" }]
}
```

Output:

```json
{ "scope": "project", "created": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "uses", "scope": "project" }] }
```

## Delete tools

### `delete_observations`

```json
{
  "scope": "personal",
  "deletions": [{ "entityName": "User profile", "observations": ["Old preference."] }]
}
```

Output: string `Deleted observations from entities (<scope>): <names>`.

### `delete_relations`

```json
{
  "scope": "project",
  "relations": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "uses" }]
}
```

Output: string `Deleted <n> relation(s) (<scope>)`.

### `delete_entities`

Deletes entities with their observations and linked relations. Destructive.

```json
{ "scope": "project", "entityNames": ["Test entity"] }
```

Output: string `Deleted entities (<scope>): <names>`.

## Index maintenance tools (administrative)

Writes to observations, entities and imports enqueue text/vector index work automatically: one bounded batch runs in `ctx.waitUntil` after each write, and the Cron Trigger recovers pending, retrying and stale work. These tools are for initial backfill acceleration, monitoring and reindexing. They are registered **only** for an admin request (`MCP_ADMIN_TOKEN`, or `MCP_TOKEN` when `ADMIN_TOOLS_ENABLED="true"`). An AI agent with the ordinary token cannot call them.

### `index_status`

Administrative tool. Reports counts and timestamps only; never returns memory text.

```json
{ "scope": "project" }
```

Output:

```json
{
  "semantic": { "enabled": true, "bindingsPresent": true, "minScore": 0.50 },
  "model": "@cf/baai/bge-m3",
  "dimensions": 1024,
  "schemaVersion": "v1",
  "observations": 120,
  "indexed": 118,
  "incompatibleVectors": 0,
  "pendingVisibility": 2,
  "pendingUpserts": 2,
  "retryingUpserts": 0,
  "exhaustedUpserts": 0,
  "pendingDeletes": 0,
  "pendingTombstones": 0,
  "retryingDeletes": 0,
  "exhaustedDeletes": 0,
  "oldestPendingAgeSeconds": 42,
  "lastSyncAt": "2026-12-18T10:00:00.000Z",
  "lastIndexedAt": "2026-12-18T09:58:31.000Z",
  "lastError": null,
  "state": "indexing"
}
```

- `indexed` means Vectorize accepted the upsert and D1 state was recorded, not that the vector is already proven queryable (Vectorize is eventually consistent).
- `pendingVisibility` counts vectors recorded within `VECTORIZE_VISIBILITY_WINDOW_MS` (default 180 s).
- `exhaustedUpserts` / `exhaustedDeletes` count rows that reached `SYNC_MAX_ATTEMPTS`; they stay in D1 and can be retried explicitly.
- `state`: `disabled`, `ready`, `indexing`, `retrying`, `degraded`.

### `sync_index`

Administrative tool. Processes pending vector index work in bounded batches. Does not modify memory content.

```json
{ "scope": "project", "limit": 20, "rebuild": false, "retryExhausted": false }
```

| Field | Type | Default | Notes |
|---|---|---|---|
| `scope` | enum | all scopes | Restrict processing to one scope |
| `limit` | integer | `10` | 1–50 upserts processed in this call; deletes are processed in a bounded batch too |
| `rebuild` | boolean | `false` | Deletes stored vector state for the scope (or all scopes) and re-enqueues all observations for re-embedding. Rate-limited per scope by `REBUILD_COOLDOWN_MS` (default 10 minutes); repeating too soon returns an error |
| `retryExhausted` | boolean | `false` | Optional. Releases rows marked exhausted (resets attempts) before processing |

Output:

```json
{
  "enabled": true,
  "rebuild": false,
  "summary": {
    "enabled": true,
    "upserts": 2,
    "upsertsSkipped": 0,
    "upsertsFailed": 0,
    "deletes": 0,
    "deletesFailed": 0,
    "pendingUpserts": 0,
    "pendingDeletes": 0
  },
  "status": { "observations": 120, "indexed": 120, "pendingUpserts": 0, "...": "..." }
}
```

If semantic bindings are missing or semantic search is disabled, the tool returns `enabled: false`, a message and the current status without changing queues. Routine use is not needed: cron and `waitUntil` handle retries. Repeat `sync_index` calls to drain large backfills; use `rebuild: true` only after a model/index change or on explicit request.

## Import and export

### `export_memory`

```json
{ "scope": "personal" }
```

Output: JSONL text in the `@modelcontextprotocol/server-memory` format (see [JSONL format](jsonl-format.md)). Empty string if the scope is empty. The format is unchanged by hybrid search.

### `import_memory`

```json
{
  "scope": "personal",
  "jsonl": "{\"type\":\"entity\",\"name\":\"Example\",\"entityType\":\"note\",\"observations\":[\"Text\"]}\n",
  "mode": "merge"
}
```

Output:

```json
{ "scope": "personal", "mode": "merge", "entities": 1, "observations": 1, "relations": 0, "skippedLines": 0 }
```

`mode: "replace"` first deletes all data in the selected scope. Use it only after a backup export. Imported/deleted observations are queued for index synchronization automatically.

## Errors

- `401 {"error":"unauthorized"}`: missing or wrong token, or secret `MCP_TOKEN` not set.
- `404 Not found`: path other than `/mcp`.
- `405`: GET or DELETE on `/mcp` (stateless handler).
- `Tool sync_index not found` / `Tool index_status not found`: the request used the ordinary member token; use `MCP_ADMIN_TOKEN`.
- `Rebuild rate limited ...`: wait for `REBUILD_COOLDOWN_MS` or use normal `sync_index` batches (cron also continues).
- `no such table: observations_fts` / queue tables: apply migration `0002_hybrid_search.sql`.
- `no such column: schema_version` / `no such table: index_meta`: apply migration `0003_hardening.sql`.
- Validation or D1 errors are returned as MCP tool errors.
