# 14: Export and Backup

Export each BuffyMind scope (`personal`, `professional`, `project`) to its own JSONL file. Because `@modelcontextprotocol/server-memory` JSONL has no `scope` field, keeping one file per scope guarantees clean restores.

## Export via CLI

```bash
export BUFFYMIND_MCP_URL="https://<worker-host>/mcp"
export BUFFYMIND_MCP_TOKEN="<MCP_TOKEN>"

# Export all three scopes into backups/backup-<scope>.jsonl
node scripts/buffymind.mjs export-all backups/

# Or export a single scope
node scripts/buffymind.mjs export personal backup-personal.jsonl
```

Store backups outside the repository in a private directory. Never commit real memory exports.

## Export via MCP tool

```json
{ "scope": "personal" }
```

`export_memory` returns the JSONL string (empty if the scope has no entities).

## What is exported

Only the authoritative graph (`entities`, `observations`, `relations`) is exported. Derived indexes (`observations_fts`, `observation_vectors`, Vectorize vectors, sync queues) are rebuilt automatically when restoring into D1 ([Guide 16](16-disaster-recovery.md)). Note that raw Cloudflare D1 SQL export fails on databases containing FTS5 virtual tables, so JSONL export is the primary portable backup format.
