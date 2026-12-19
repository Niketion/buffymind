# Import and Export

BuffyMind imports and exports memory in the `@modelcontextprotocol/server-memory` JSON Lines (JSONL) format. Each scope (`personal`, `professional`, `project`) is exported to its own file so restores stay cleanly separated.

For the exact record schema and rules, see [JSONL Format Reference](../reference/jsonl-format.md).

## Export and backup

Exporting produces only the authoritative knowledge graph (`entities`, `observations`, `relations`). Derived indexes (`observations_fts`, `observation_vectors`, Vectorize vectors, and sync queues) are rebuilt automatically on restore.

> **Important:** Cloudflare's raw D1 SQL export fails on databases containing FTS5 virtual tables. Use BuffyMind JSONL exports as your primary portable backup format.

### Export via CLI

Set `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` in your shell session, then export to a private directory **outside** the repository (never commit real memory backups to Git).

Windows PowerShell:

```powershell
$env:BUFFYMIND_MCP_URL = "https://<your-worker>.workers.dev/mcp"
$env:BUFFYMIND_MCP_TOKEN = "<MCP_TOKEN>"

# Export all three scopes into backup-personal.jsonl, backup-professional.jsonl, backup-project.jsonl
node scripts/buffymind.mjs export-all ..\buffymind-backups\

# Or export a single scope
node scripts/buffymind.mjs export personal ..\buffymind-backups\backup-personal.jsonl
```

macOS and Linux:

```bash
export BUFFYMIND_MCP_URL="https://<your-worker>.workers.dev/mcp"
export BUFFYMIND_MCP_TOKEN="<MCP_TOKEN>"

# Export all three scopes
node scripts/buffymind.mjs export-all ../buffymind-backups/

# Or export a single scope
node scripts/buffymind.mjs export personal ../buffymind-backups/backup-personal.jsonl
```

### Export via MCP tool

Call `export_memory`:

```json
{ "scope": "personal" }
```

The tool returns the JSONL text (or an empty string if the scope has no entities).

## Import existing MCP memory

Before importing, always back up the target scope using the export commands above.

Requirements:
- A deployed Worker with migrations `0001` through `0006` applied.
- A valid JSONL file of at most 1,000,000 characters per `import_memory` call.
- For `--replace`, a non-empty payload with valid entity/relation records and field types, values within the field limits, and relations whose endpoints are defined in the same payload. Replace validates the whole file before changing data and fails without partial changes.

### Import via CLI

```bash
# Safe merge (default): keeps existing data and deduplicates
node scripts/buffymind.mjs import personal memory-export.jsonl

# Destructive replace: clears ONLY the target scope before importing
node scripts/buffymind.mjs import personal memory-export.jsonl --replace
```

### Import via MCP tool

```json
{ "scope": "personal", "jsonl": "<file contents>", "mode": "merge" }
```

Check the response `{ entities, observations, relations, skippedLines }`. In merge mode, `skippedLines > 0` means invalid JSON, invalid/oversized records, or dangling relations were skipped; fix them and re-import with `merge` if needed. In replace mode, any invalid input rejects the whole import with a line-specific validation error and leaves existing memory unchanged.

### Post-import vector indexing

- **Keyword search (FTS5)** updates inside the same D1 transaction, so imported memories are searchable by keyword immediately.
- **Semantic search (Vectorize)** queues vector upserts in D1 and drains them automatically via `ctx.waitUntil` and the 5-minute Cron Trigger.
- **Replace bookkeeping** queues deletes for replaced observations and upserts for new observations in the same atomic D1 batch. If the replace fails, graph rows, FTS5 entries, and vector queue/tombstone changes roll back together.

For large imports, you can accelerate vector indexing from an admin shell:

Windows PowerShell:

```powershell
$env:BUFFYMIND_MCP_ADMIN_TOKEN = "<MCP_ADMIN_TOKEN>"
node scripts/buffymind.mjs index-status --scope personal
node scripts/buffymind.mjs sync-index --scope personal --limit 20
```

macOS and Linux:

```bash
export BUFFYMIND_MCP_ADMIN_TOKEN="<MCP_ADMIN_TOKEN>"
node scripts/buffymind.mjs index-status --scope personal
node scripts/buffymind.mjs sync-index --scope personal --limit 20
```

Repeat `sync-index --scope personal --limit 20` until `pendingUpserts` reaches `0`. Allow 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`) for newly upserted vectors to appear in semantic queries.

### Rollback after an accidental `--replace`

If you ran `--replace` on the wrong scope, re-import the backup you took beforehand using `--replace` on that same scope.
