# JSONL Format Reference

BuffyMind imports and exports JSON Lines compatible with `@modelcontextprotocol/server-memory`: one JSON object per line, no header, and no `scope` field.

## Entity Record

```json
{"type":"entity","name":"User profile","entityType":"person","observations":["Backend developer (example).","Prefers short answers in English (example)."]}
```

- `type`: `"entity"`
- `name`: non-empty string (max 200 chars)
- `entityType`: string (max 100 chars; empty defaults to `"entity"`)
- `observations`: array of strings (each max 8,000 chars; empty strings are ignored)

## Relation Record

```json
{"type":"relation","from":"User profile","to":"PostgreSQL","relationType":"uses"}
```

- `type`: `"relation"`
- `from`, `to`, `relationType`: non-empty strings

## Example (`examples/memory.example.jsonl`)

```jsonl
{"type":"entity","name":"User profile","entityType":"person","observations":["Backend developer (example).","Prefers short answers in English (example)."]}
{"type":"entity","name":"PostgreSQL","entityType":"technology","observations":["Relational database used in the example project."]}
{"type":"relation","from":"User profile","to":"PostgreSQL","relationType":"uses"}
```

## Import Rules

- Max payload per `import_memory` call: 1,000,000 characters.
- Empty lines are ignored. Invalid JSON, unknown `type`, or missing required fields increment `skippedLines`.
- Duplicate entities in the same file are merged; duplicate observations are deduplicated.
- `mode: "merge"` (default): updates `entity_type` for existing entities (which automatically triggers vector re-embedding via migration `0006` if `entity_type` changed), inserts missing observations with `INSERT OR IGNORE`, and inserts relations only when both endpoints exist in the scope.
- `mode: "replace"`: deletes all relations, observations, and entities in the target scope first, then imports. Other scopes are untouched.

## Export Rules

`export_memory` outputs all entities first (always including `"observations": [...]`), followed by all relations. Because `scope` is passed as a tool/CLI parameter rather than embedded in the file, exporting and re-importing the same file with `mode: "merge"` is idempotent.
