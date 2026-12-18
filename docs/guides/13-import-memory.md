# 13: Import Existing MCP Memory

Import a `@modelcontextprotocol/server-memory` JSONL file into a single BuffyMind scope (`personal`, `professional`, or `project`).

## Prerequisites

- Deployed Worker with migrations `0001` through `0006` applied ([Guide 05](05-migrations.md)).
- Valid JSONL file ([JSONL format reference](../reference/jsonl-format.md)), max 1,000,000 characters per `import_memory` call.
- Fresh backup export of the target scope ([Guide 14](14-export-backup.md)).

## Import via CLI

```bash
export BUFFYMIND_MCP_URL="https://<worker-host>/mcp"
export BUFFYMIND_MCP_TOKEN="<MCP_TOKEN>"

# Safe merge (default): deduplicates and preserves existing data
node scripts/buffymind.mjs import personal memory-export.jsonl

# Destructive replace: clears only the target scope before importing
node scripts/buffymind.mjs import personal memory-export.jsonl --replace
```

Or via MCP tool `import_memory`:

```json
{ "scope": "personal", "jsonl": "<file contents>", "mode": "merge" }
```

Check the output `{ entities, observations, relations, skippedLines }`. If `skippedLines > 0`, inspect the invalid JSONL lines and re-import corrected records with `merge`.

## Post-import indexing

FTS5 updates in the same D1 transaction, so keyword hits work immediately. Vector upserts are queued in D1 and drained automatically by `ctx.waitUntil` and the 5-minute Cron Trigger.

For large imports, an admin can accelerate vector sync from the CLI:

```bash
export BUFFYMIND_MCP_ADMIN_TOKEN="<MCP_ADMIN_TOKEN>"
node scripts/buffymind.mjs index-status --scope personal
node scripts/buffymind.mjs sync-index --scope personal --limit 20
```

Repeat `sync-index` until `pendingUpserts` reaches `0`. Allow 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`) for newly upserted vectors to become visible to semantic queries.

## Rollback

If `--replace` was run on the wrong scope, re-import the pre-import backup with `--replace`.
