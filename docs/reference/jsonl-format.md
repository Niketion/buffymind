# JSONL format

BuffyMind imports and exports the JSON Lines format used by `@modelcontextprotocol/server-memory`: one JSON record per line, no header and no `scope` field.

## Entity

```json
{"type":"entity","name":"Profilo utente","entityType":"persona","observations":["Sviluppatore backend (esempio).","Preferisce risposte brevi in italiano (esempio)."]}
```

Fields:

- `type`: `"entity"`
- `name`: non-empty string, entity name
- `entityType`: string; an empty value becomes `"entity"`
- `observations`: array of strings; empty observations are ignored

## Relation

```json
{"type":"relation","from":"Profilo utente","to":"PostgreSQL","relationType":"usa"}
```

Fields:

- `type`: `"relation"`
- `from`, `to`, `relationType`: non-empty strings

## Full example

Example file: `examples/memory.example.jsonl`.

```jsonl
{"type":"entity","name":"Profilo utente","entityType":"persona","observations":["Sviluppatore backend (esempio)."]}
{"type":"entity","name":"PostgreSQL","entityType":"tecnologia","observations":["Database relazionale usato nel progetto di esempio."]}
{"type":"relation","from":"Profilo utente","to":"PostgreSQL","relationType":"usa"}
```

## Import rules

- Empty lines are ignored.
- A non-JSON line, an unknown type or a record with missing required fields increases `skippedLines`.
- Entities with the same name in one file are merged; duplicate observations are removed.
- `mode: "merge"` (default): updates `entityType` when the entity exists, adds missing observations, ignores duplicates. Relations are inserted only when both entities exist in the scope after import.
- `mode: "replace"`: first deletes relations, observations and entities of the scope, then imports. Other scopes are untouched.
- Orphan observations are not created: observations always belong to an entity.

## Export

`export_memory` outputs all entities first (with an `observations` array, even when empty) and then all relations, one per line. The `scope` field is not included: the scope is the tool parameter or the `scripts/buffymind.mjs export <scope>` command argument.

Export is idempotent: importing it again with `merge` creates no duplicates.
