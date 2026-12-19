# JSONL Format Reference

BuffyMind imports and exports JSON Lines compatible with `@modelcontextprotocol/server-memory`: one JSON object per line, no header, and no `scope` field.

## Entity Record

```json
{"type":"entity","name":"User profile","entityType":"person","observations":["Backend developer (example).","Prefers short answers in English (example)."]}
```

- `type`: `"entity"`
- `name`: non-empty string (max 200 chars)
- `entityType`: optional string (max 100 chars; missing or empty defaults to `"entity"`)
- `observations`: optional array of strings (each max 8,000 chars; empty strings are ignored)

## Relation Record

```json
{"type":"relation","from":"User profile","to":"PostgreSQL","relationType":"uses"}
```

- `type`: `"relation"`
- `from`, `to`: non-empty strings (max 200 chars each)
- `relationType`: non-empty string (max 100 chars)

## Example (`examples/memory.example.jsonl`)

```jsonl
{"type":"entity","name":"User profile","entityType":"person","observations":["Backend developer (example).","Prefers short answers in English (example)."]}
{"type":"entity","name":"PostgreSQL","entityType":"technology","observations":["Relational database used in the example project."]}
{"type":"relation","from":"User profile","to":"PostgreSQL","relationType":"uses"}
```

## Import Rules

- Max payload per `import_memory` call: 1,000,000 characters.
- Empty lines are ignored. Leading and trailing whitespace is ignored; surrounding whitespace in names and types is trimmed.
- Duplicate entities in the same file are merged; duplicate observations are deduplicated.
- `mode: "merge"` (default) is non-destructive and backward-compatible: valid lines are merged, existing memories are preserved, and invalid JSON, unknown `type`, invalid records, wrong field types, oversized fields, and dangling relations are skipped and counted in `skippedLines`. A relation is valid when both endpoints exist in the payload or already exist in the target scope; endpoints in other scopes do not count.
- `mode: "replace"` validates the entire payload before any database mutation. It rejects empty or whitespace-only payloads, malformed JSON, unknown or invalid records, wrong field types, oversized fields, and dangling relations. A relation endpoint must be defined by an entity in the same payload. Validation errors report the affected line numbers and fields.
- `mode: "replace"` executes all deletes and inserts, together with trigger-driven FTS5 and vector queue/tombstone bookkeeping, in one atomic D1 batch. If validation or execution fails, the target scope and all other scopes remain unchanged. Other scopes are never modified.
- `entities`, `observations`, and `relations` count the unique valid records in the payload. Relations skipped because an endpoint is missing are not counted in `relations` and increment `skippedLines` in merge mode. A successful `replace` returns `skippedLines: 0`.

## Export Rules

`export_memory` outputs all entities first (always including `"observations": [...]`), followed by all relations. Because `scope` is passed as a tool/CLI parameter rather than embedded in the file, exporting and re-importing the same file with `mode: "merge"` is idempotent.
