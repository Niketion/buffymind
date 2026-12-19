# MCP Tools Reference

Endpoint: `POST /mcp` with `Authorization: Bearer <token>` over stateless MCP Streamable HTTP.

- `MCP_TOKEN` exposes the 13 ordinary tools: 12 memory tools plus `get_memory_policy`.
- `MCP_ADMIN_TOKEN` (or `MCP_TOKEN` when `ADMIN_TOOLS_ENABLED="true"`) exposes all 13 ordinary tools (including `get_memory_policy`) and additionally `index_status`, `sync_index`, and `GET /identity`.

Global validation limits (`server/src/search/validation.ts`):
- Arrays: max 100 items per call
- Entity / relation names: max 200 chars
- Entity types / relation types: max 100 chars
- Observation content: max 8,000 chars
- Search query: max 500 chars (`search_memory` requires 1..500 non-blank chars)
- `search_memory` limit: integer 1..20 (default 5)
- `import_memory` JSONL payload: max 1,000,000 chars

Scope behavior (`"personal" | "professional" | "project"`):
- Writes and `export_memory` default to `"personal"`.
- Reads (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`) and admin tools (`index_status`, `sync_index`) cover all scopes when `scope` is omitted.

Every tool returns MCP text content (`content[0].text`) containing JSON or a status string.

## Policy Tool

### `get_memory_policy`

Read-only, versioned source of truth for BuffyMind memory behavior. The bootstrap rule or optional skill calls it at the start of every new conversation. It requires no D1, Workers AI, or Vectorize bindings and works for both member and admin roles.

Input: `{}`

Output:

```json
{
  "policyId": "buffymind-memory-policy",
  "contract": "buffymind-memory-policy/v1",
  "version": "1.2.0",
  "policy": "# BuffyMind Dynamic Memory Policy\n...",
  "enabled": true
}
```

Notes:
- Contract fields: `policyId` (`buffymind-memory-policy`), `contract` (`buffymind-memory-policy/v1`), independent `version` (policy semantic version), non-empty `policy` (Markdown text without secrets or hostnames), and `enabled` (boolean, default `true`). Product version (`1.2.1`), policy version, and contract version are independent.
- Policy changes ship by deploying updated Worker code in `server/src/memory-policy.ts`; clients do not need to reimport the bootstrap.
- Set `MEMORY_POLICY_ENABLED="false"` (or `0`, `off`, `no`) in `server/wrangler.jsonc` and redeploy to return `enabled: false`. This is a behavioral opt-out, not a server-side authorization boundary; see [Bootstrap and Lifecycle](../guides/bootstrap-and-lifecycle.md) for client validation, fail-closed behavior, and access-control rules.

## Search and Read Tools

### `search_memory`

Observation-level retrieval supporting `hybrid` (default), `semantic`, and `keyword` modes.

Input:

```json
{
  "query": "where is project data stored",
  "scope": "project",
  "mode": "hybrid",
  "limit": 5
}
```

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `query` | string | yes | (none) | Non-blank after trim, 1..500 chars |
| `scope` | enum | no | all scopes | `personal`, `professional`, `project` |
| `mode` | enum | no | `hybrid` | `hybrid`, `semantic`, `keyword` |
| `limit` | integer | no | `5` | 1..20 |

Output:

```json
{
  "query": "where is project data stored",
  "scope": "project",
  "requestedMode": "hybrid",
  "usedMode": "hybrid",
  "fallback": false,
  "results": [
    {
      "observationId": 12,
      "content": "The project uses PostgreSQL as its relational database.",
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

Notes:
- `keyword`: D1 FTS5 + BM25 (`score = -bm25`).
- `semantic`: Workers AI + Vectorize cosine similarity (`score` = cosine similarity) verified against D1. Throws an MCP error if semantic search is disabled or unavailable.
- `hybrid`: RRF (`sum(1 / (60 + rank))`) with multi-token keyword gating. Falls back to `keyword` with `fallback: true` and `fallbackReason: "semantic_disabled"` or `"semantic_unavailable"` when semantic search cannot run.
- Scores are relative rankings, not probabilities.

### `search_nodes`

Case-insensitive `LIKE` search across entity names, entity types, observations, and relation types. Use before edits or deletions to find exact entity names.

```json
{ "query": "PostgreSQL", "scope": "project" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

### `open_nodes`

Fetch specific entities by exact name with their observations and relations between them.

```json
{ "names": ["User profile", "PostgreSQL"], "scope": "personal" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

### `read_graph`

Return all entities and relations for one scope (or all scopes if omitted). Avoid calling this unless targeted search is insufficient.

```json
{ "scope": "professional" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

Shapes:
- `Entity`: `{ "name": "...", "entityType": "...", "observations": ["..."], "scope": "..." }`
- `Relation`: `{ "from": "...", "to": "...", "relationType": "...", "scope": "..." }`

## Write Tools

### `create_entities`

Create new entities with optional observations. Existing entities in the target scope are skipped.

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

Output: `{ "scope": "personal", "created": [Entity] }`.

### `add_observations`

Append observations to existing entities. Missing entities and duplicate observations are skipped.

```json
{
  "scope": "personal",
  "observations": [
    { "entityName": "User profile", "contents": ["Prefers PostgreSQL (2026-12-17)."] }
  ]
}
```

Output: `{ "scope": "personal", "results": [{ "entityName": "User profile", "addedObservations": ["..."] }] }`.

### `create_relations`

Create relations between existing entities in the same scope. Duplicates and missing endpoints are ignored.

```json
{
  "scope": "project",
  "relations": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "uses" }]
}
```

Output: `{ "scope": "project", "created": [Relation] }`.

## Delete Tools

### `delete_observations`

```json
{
  "scope": "personal",
  "deletions": [{ "entityName": "User profile", "observations": ["Old preference."] }]
}
```

Output: `"Deleted observations from entities (<scope>): <names>"`.

### `delete_relations`

```json
{
  "scope": "project",
  "relations": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "uses" }]
}
```

Output: `"Deleted <n> relation(s) (<scope>)"`.

### `delete_entities`

Deletes entities and cascades to their observations and relations.

```json
{ "scope": "project", "entityNames": ["Test entity"] }
```

Output: `"Deleted entities (<scope>): <names>"`.

## Transfer Tools

### `export_memory`

```json
{ "scope": "personal" }
```

Output: JSONL string in `@modelcontextprotocol/server-memory` format (empty string if scope is empty).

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

`mode: "merge"` (default) merges and deduplicates without deleting existing data. It skips invalid, oversized, or dangling records and counts them in `skippedLines`.

`mode: "replace"` validates the complete JSONL payload before any database mutation. It rejects empty or whitespace-only input, malformed JSON, invalid records or field types, oversized fields, and dangling relations with line-specific validation errors. On success, it replaces only the target scope in one atomic D1 batch (including FTS5 and vector queue/tombstone bookkeeping). A validation or execution failure leaves the target scope and all other scopes unchanged. Always export a backup before using `replace`.

## Administrative Tools

Registered only when authenticated with `MCP_ADMIN_TOKEN` (or `MCP_TOKEN` with `ADMIN_TOOLS_ENABLED="true"`). These tools are hidden from regular member sessions; `get_memory_policy` remains available to both roles.

### `index_status`

Read-only status snapshot. Returns counts and timestamps only, never memory text.

Input: `{ "scope": "project" }` (optional).

Output:

```json
{
  "semantic": { "enabled": true, "bindingsPresent": true, "minScore": 0.5 },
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
  "retryingDeletes": 0,
  "exhaustedDeletes": 0,
  "pendingTombstones": 0,
  "oldestPendingAgeSeconds": 42,
  "lastSyncAt": "2026-12-18T10:00:00.000Z",
  "lastIndexedAt": "2026-12-18T09:58:31.000Z",
  "lastError": null,
  "state": "indexing"
}
```

`state` values: `"disabled"`, `"ready"`, `"indexing"`, `"retrying"`, `"degraded"`.

### `sync_index`

Processes bounded batches of pending deletes, tombstones, and upserts. Never modifies memory rows.

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `scope` | enum | all scopes | Restrict processing to one scope |
| `limit` | integer | `10` | 1..50 upserts per call (deletes up to 100, tombstones up to 50) |
| `rebuild` | boolean | `false` | Clears `observation_vectors` for the scope (or all scopes) and re-enqueues all observations. Rate-limited by `REBUILD_COOLDOWN_MS` (default 10 min). |
| `retryExhausted` | boolean | `false` | Resets `exhausted_at` and attempt counts before processing |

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
    "tombstonesResolved": 0,
    "tombstonesFailed": 0,
    "pendingUpserts": 0,
    "pendingDeletes": 0,
    "pendingTombstones": 0
  },
  "status": { "...": "..." }
}
```

## HTTP and Tool Errors

- `401 {"error":"unauthorized"}`: missing/invalid Bearer token, or `MCP_TOKEN` not set.
- `404 Not found`: unknown path, or `GET /identity` called with a non-admin token.
- `405 Method not allowed`: `GET`/`DELETE` on `/mcp`, or non-`GET` on `/identity`.
- `Tool index_status / sync_index not found`: called with `MCP_TOKEN` instead of `MCP_ADMIN_TOKEN`.
- `Rebuild rate limited for this scope. Retry after <N> seconds.`: cooldown active.
- `no such table: observations_fts` / `index_meta` / `vector_tombstones`: missing D1 migrations (`0002` through `0006`).
