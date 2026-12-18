# Prompt — Import existing MCP memory

Copy this prompt into a Freebuff session to import an existing JSONL knowledge graph into an existing BuffyMind instance.

---

You are importing an existing memory graph into an existing BuffyMind instance. Do not create Cloudflare resources, do not redeploy and do not change account settings.

Read first:

- `docs/guides/13-import-memory.md`
- `docs/guides/14-export-backup.md`
- `docs/guides/19-hybrid-search.md`
- `docs/reference/jsonl-format.md`
- `docs/reference/mcp-tools.md`

Steps:

1. Ask the user for the JSONL file path and the target scope (`personal`, `professional` or `project`). Check that the file exists locally and contains one JSON object per line with types `entity` and `relation`.
2. Export the target scope as a backup before importing (guide 14). Keep the backup outside the repository and never commit it. Do not print memory content to logs or chat unless the user asks.
3. Import with `import_memory` or `scripts/buffymind.mjs import <scope> <file>` using `mode: "merge"` (default). Use `mode: "replace"` only if the user explicitly asks to replace the scope and a backup exists.
4. Report `entities`, `observations`, `relations`, `skippedLines`. If `skippedLines > 0`, do not retry blindly: show the line numbers that failed validation and ask the user how to proceed.
5. Index synchronization is automatic and asynchronous: FTS5 updates in the same D1 transaction, and vector work is queued in D1 for `waitUntil` and the Cron Trigger. Agents do not have access to maintenance tools (`index_status`, `sync_index`). Only if the user provides an admin CLI environment (`BUFFYMIND_MCP_ADMIN_TOKEN`), optionally check progress with `index-status` and accelerate with `sync-index --limit 20` in bounded batches; never use `--rebuild` unless the user asks.
6. Verify with a read-only `search_memory` in `keyword` or `hybrid` mode on the imported scope. Keyword results are immediate; semantic results may need a few seconds for the vector sync and Vectorize visibility. Do not modify or delete existing memories.
7. Do not print tokens or secrets. Do not modify the active account skill or Account Instructions.
8. Report what was imported, the backup location (private path only if the user wants it), skipped lines, whether indexing was observed via the admin CLI (if used) and whether semantic search was enabled or fell back to keyword.
