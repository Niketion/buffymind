# 13 — Import existing MCP memory

## Goal

Import an existing knowledge graph in JSONL format into a BuffyMind scope (for example a graph exported from `@modelcontextprotocol/server-memory`).

## Prerequisites

- BuffyMind Worker active and token available.
- Source file in JSONL format compatible with `@modelcontextprotocol/server-memory` (see `docs/reference/jsonl-format.md`).
- A backup export of the target scope if it already contains data.

## Steps

1. Check the source file: one JSON object per line, types `entity` and `relation`.
2. Choose the target scope: `personal`, `professional` or `project`.
3. Export the target scope first as backup (guide 14).
4. Import with `mode: "merge"` (default). This adds missing data, deduplicates, and never deletes existing data.
5. Use `mode: "replace"` only when you intentionally want to clear the target scope before import.
6. Read the result: `entities`, `observations`, `relations`, `skippedLines`.
7. If `skippedLines > 0`, inspect the invalid lines and re-import only corrected data with `merge`.
8. Relations whose entities are missing are not inserted: import entity lines before relation lines (the standard format already does this).

## Commands

With the CLI script:

```bash
export BUFFYMIND_MCP_URL="https://<worker>/mcp"
export BUFFYMIND_MCP_TOKEN="<token>"

# Safe merge into the personal scope
node scripts/buffymind.mjs import personal memory-export.jsonl

# Replace the target scope only (destructive for that scope)
node scripts/buffymind.mjs import personal memory-export.jsonl --replace
```

Through the agent or MCP tool `import_memory`:

```json
{ "scope": "personal", "jsonl": "<contents of file>", "mode": "merge" }
```

## Expected result

- Result shows `entities`, `observations`, `relations` and `skippedLines: 0`.
- Search with `search_nodes` finds the imported entities.
- Other scopes are untouched.

## Common errors

- `skippedLines > 0`: invalid JSON lines or missing `name`, `from`, `to`, `relationType`.
- Missing relations on import: the source entities must exist in the same scope.
- `401`: token or secret problem.
- Used `--replace` on the wrong scope: restore the backup export of that scope.

## Rollback

- Before a `merge`: nothing to roll back if data is unwanted; export, then delete the imported entities or re-import a clean backup.
- Before a `replace`: import the backup file exported in step 3 with `--replace` or `merge` as appropriate.
