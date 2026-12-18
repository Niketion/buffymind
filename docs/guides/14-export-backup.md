# 14 — Export and backup

## Goal

Export BuffyMind memory in JSONL format and keep regular backups.

## Prerequisites

- BuffyMind Worker active and token available.
- Node.js 22.19+ for the CLI script and tests.

## Steps

1. Set `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` for the current session only.
2. Export each scope separately: `personal`, `professional`, `project`. The format has no scope field, so one file per scope is the safest backup.
3. Store backup files outside the repository in a private folder. They contain personal data and must never be committed.
4. Run exports regularly (for example before updates, imports or cleanup).
5. Verify the file contains one JSON object per line.
6. To restore, use guide 13 with `merge` (safer) or `replace`.

## Commands

```bash
export BUFFYMIND_MCP_URL="https://<worker>/mcp"
export BUFFYMIND_MCP_TOKEN="<token>"

node scripts/buffymind.mjs export-all backups/
# or one file at a time:
node scripts/buffymind.mjs export personal backup-personal.jsonl
node scripts/buffymind.mjs export professional backup-professional.jsonl
node scripts/buffymind.mjs export project backup-project.jsonl

wc -l backups/backup-personal.jsonl
```

`export-all <directory>` writes `backup-personal.jsonl`, `backup-professional.jsonl` and `backup-project.jsonl`. FTS5, vector state and queues are derived indexes and are not exported: they are rebuilt from D1/JSONL after restore (guide 16).

Through the MCP tool `export_memory`:

```json
{ "scope": "personal" }
```

The output text is the JSONL content.

## Expected result

- Each command reports the number of exported lines.
- Files contain entities and relations in JSONL format, with no scope field.
- No token appears in the exported files.

## Common errors

- Empty file: the scope is empty, or the scope name is wrong.
- `404` or `401`: wrong URL or token.
- Backup saved inside the repository: move it to a private folder; `.gitignore` excludes `*.jsonl` except the example, but manual care is still required.

## Rollback

Exports are read-only and do not change memory. Delete a local backup file to remove it. To undo an import, use the backup from before the import with guide 13.
