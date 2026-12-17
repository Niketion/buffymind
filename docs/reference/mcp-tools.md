# MCP tools

Endpoint: `POST /mcp` with header `Authorization: Bearer <MCP_TOKEN>`. Transport: stateless MCP Streamable HTTP.

All tools accept the optional parameter `scope`: `"personal" | "professional" | "project"`.

- For write tools the default is `personal`.
- For read tools (`read_graph`, `search_nodes`, `open_nodes`) omitting `scope` means all scopes.
- For `export_memory` and `import_memory` the default is `personal`.

Each result is text content (`content[0].text`) with JSON or a confirmation string.

## Read tools

### `search_nodes`

Searches entities by name, type, observations and relation type.

```json
{ "query": "PostgreSQL", "scope": "project" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

### `open_nodes`

Opens known entities by exact name with their observations and relations between them.

```json
{ "names": ["Profilo utente", "PostgreSQL"], "scope": "personal" }
```

Output: `{ "entities": [Entity], "relations": [Relation] }`.

### `read_graph`

Reads the graph. Use it only when `search_nodes` and `open_nodes` are not enough.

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
      "name": "Profilo utente",
      "entityType": "persona",
      "observations": ["Sviluppatore backend.", "Preferisce risposte brevi."]
    }
  ]
}
```

Output:

```json
{ "scope": "personal", "created": [{ "name": "Profilo utente", "entityType": "persona", "observations": ["..."], "scope": "personal" }] }
```

### `add_observations`

Adds observations to existing entities. Missing entities and duplicate observations are skipped.

```json
{
  "scope": "personal",
  "observations": [
    { "entityName": "Profilo utente", "contents": ["Preferisce PostgreSQL (17 dicembre 2026)."] }
  ]
}
```

Output:

```json
{ "scope": "personal", "results": [{ "entityName": "Profilo utente", "addedObservations": ["Preferisce PostgreSQL (17 dicembre 2026)."] }] }
```

### `create_relations`

Creates relations between existing entities in the same scope. Duplicates and missing entities are skipped.

```json
{
  "scope": "project",
  "relations": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "usa" }]
}
```

Output:

```json
{ "scope": "project", "created": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "usa", "scope": "project" }] }
```

## Delete tools

### `delete_observations`

```json
{
  "scope": "personal",
  "deletions": [{ "entityName": "Profilo utente", "observations": ["Old preference."] }]
}
```

Output: string `Deleted observations from entities (<scope>): <names>`.

### `delete_relations`

```json
{
  "scope": "project",
  "relations": [{ "from": "BuffyMind", "to": "Cloudflare D1", "relationType": "usa" }]
}
```

Output: string `Deleted <n> relation(s) (<scope>)`.

### `delete_entities`

Deletes entities with their observations and linked relations. Destructive.

```json
{ "scope": "project", "entityNames": ["Test entity"] }
```

Output: string `Deleted entities (<scope>): <names>`.

## Import and export

### `export_memory`

```json
{ "scope": "personal" }
```

Output: JSONL text in the `@modelcontextprotocol/server-memory` format (see [JSONL format](jsonl-format.md)). Empty string if the scope is empty.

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

`mode: "replace"` first deletes all data in the selected scope. Use it only after a backup export.

## Errors

- `401 {"error":"unauthorized"}`: missing or wrong token, or secret `MCP_TOKEN` not set.
- `404 Not found`: path other than `/mcp`.
- `405`: GET or DELETE on `/mcp` (stateless handler).
- Validation or D1 errors are returned as MCP tool errors.
