# Prompt: Import Existing Memory

Copy everything below the separator into a new Freebuff chat to import an existing JSONL knowledge graph into an existing BuffyMind instance.

---

Import a local JSONL memory graph into an existing BuffyMind v1.2.0 instance. Do not create Cloudflare resources, redeploy the Worker, or modify Freebuff account settings.

Read first:
- `docs/guides/13-import-memory.md`
- `docs/guides/14-export-backup.md`
- `docs/guides/19-hybrid-search.md`
- `docs/reference/jsonl-format.md`
- `docs/reference/mcp-tools.md`

Execute in order:

1. **Validate inputs.** Ask the user for the local JSONL file path and target scope (`personal`, `professional`, or `project`). Verify the file exists, is at most 1,000,000 characters per call, and contains one JSON object per line (`type: "entity"` or `type: "relation"`).
2. **Back up the target scope.** Export the current target scope to a private path outside the repository (`docs/guides/14-export-backup.md`). Never commit backups or print memory contents to chat unless explicitly requested.
3. **Import with `merge`.** Run `import_memory` (or `node scripts/buffymind.mjs import <scope> <file>`) with `mode: "merge"` (default). Use `mode: "replace"` only if the user explicitly requests it and a fresh backup exists.
4. **Check skipped lines.** Report `entities`, `observations`, `relations`, and `skippedLines`. If `skippedLines > 0`, stop and report the invalid line numbers before taking further action.
5. **Handle vector indexing.** FTS5 updates inside the same D1 transaction. Vector upserts are queued in D1 and drained automatically by `ctx.waitUntil` and the 5-minute Cron Trigger (`*/5 * * * *`).
   - Regular agents do not have access to `index_status` or `sync_index`.
   - If the user runs from an admin shell with `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_ADMIN_TOKEN`, check queue status with `node scripts/buffymind.mjs index-status --scope <scope>` and optionally accelerate backfill with `node scripts/buffymind.mjs sync-index --scope <scope> --limit 20` until `pendingUpserts` reaches `0`. Do not pass `--rebuild` unless requested.
   - Note that Vectorize takes 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`) for newly upserted vectors to become visible to semantic queries (`pendingVisibility` tracks this window).
6. **Verify read-only.** Run one read-only `search_memory` query on the target scope. Keyword hits are immediate; hybrid falls back to keyword until semantic vectors are indexed and visible.
7. **Report.** Return counts imported, backup status (without leaking secrets or private contents), skipped lines, admin sync status (if used), and whether `search_memory` returned `usedMode: "hybrid"` or fell back to `keyword`.
