# 13 — Import existing MCP memory

## Goal

Import an existing knowledge graph in JSONL format into a BuffyMind scope (for example a graph exported from `@modelcontextprotocol/server-memory`).

## Prerequisites

- BuffyMind Worker active and token available.
- Source file in JSONL format compatible with `@modelcontextprotocol/server-memory` (see `docs/reference/jsonl-format.md`).
- A backup export of the target scope if it already contains data.
- Migrations applied, including `0002_hybrid_search.sql` and `0003_hardening.sql` (guide 05).

## Steps

1. Check the source file: one JSON object per line, types `entity` and `relation`.
2. Choose the target scope: `personal`, `professional` or `project`.
3. Export the target scope first as backup (guide 14).
4. Import with `mode: "merge"` (default). This adds missing data, deduplicates, and never deletes existing data.
5. Use `mode: "replace"` only when you intentionally want to clear the target scope before import.
6. Read the result: `entities`, `observations`, `relations`, `skippedLines`.
7. If `skippedLines > 0`, inspect the invalid lines and re-import only corrected data with `merge`.
8. Relations whose entities are missing are not inserted: import entity lines before relation lines (the standard format already does it).
9. Index synchronization is automatic: FTS5 updates in the same D1 transaction; vector sync work is queued in D1, scheduled after the write in `waitUntil` and recovered by the Cron Trigger. Agents do not call maintenance tools. For large imports, an administrator can accelerate the backfill from the CLI with `sync-index` in batches (admin token, guide 19) until pending work is zero. The JSONL format is unchanged.

## Commands

With the CLI script:

```bash
export BUFFYMIND_MCP_URL="https://<worker>/mcp"
export BUFFYMIND_MCP_TOKEN="<token>"
export BUFFYMIND_MCP_ADMIN_TOKEN="<admin token>"   # only for index-status/sync-index

# Safe merge into the personal scope
node scripts/buffymind.mjs import personal memory-export.jsonl

# Replace the target scope only (destructive for that scope)
node scripts/buffymind.mjs import personal memory-export.jsonl --replace

# Optional: complete pending vector index work faster after a large import
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
```

Through the agent or MCP tool `import_memory`:

```json
{ "scope": "personal", "jsonl": "<contents of file>", "mode": "merge" }
```

## Expected result

- Result shows `entities`, `observations`, `relations` and `skippedLines: 0`.
- Search with `search_nodes` (entity-level) and `search_memory` keyword mode (observation-level) finds the imported data.
- Vector work drains automatically (background batch and cron); an admin can watch `pendingUpserts` decrease with `sync-index`. Semantic results include imported observations once indexed and visible in Vectorize.
- Other scopes are untouched.

## Common errors

- `skippedLines > 0`: invalid JSON lines or missing `name`, `from`, `to`, `relationType`.
- Missing relations on import: the source entities must exist in the same scope.
- `401`: token or secret problem.
- `no such table: observations_fts`: migration 0002 not applied.
- Used `--replace` on the wrong scope: restore the backup export of that scope.

## Rollback

- Before a `merge`: nothing to roll back if data is unwanted; export, then delete the imported entities or re-import a clean backup.
- Before a `replace`: import the backup file exported in step 3 with `--replace` or `merge` as appropriate. Index queues and FTS follow the D1 changes automatically.
