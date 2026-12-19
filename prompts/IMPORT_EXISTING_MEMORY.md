# Prompt: Import Existing Memory

Use this prompt to back up a target scope and import a `@modelcontextprotocol/server-memory` JSONL file into an existing BuffyMind instance.

Copy everything below the separator into a new chat.

---

### Objective

Safely import a local JSONL memory file into one scope (`personal`, `professional`, or `project`) of an existing BuffyMind instance, with a pre-import backup and post-import verification.

### Minimum documentation to read

- `docs/guides/import-and-export.md`
- `docs/reference/jsonl-format.md`

### Required inputs and prerequisites

Ask the user for:
- The local path to the JSONL file to import.
- The target scope: `personal`, `professional`, or `project`.
- Whether they want `merge` (default, safe) or `replace` (clears the target scope first).

### Actions you can execute locally

1. Verify the JSONL file exists, is at most 1,000,000 characters, and contains valid JSON objects (`type: "entity"` or `type: "relation"`) with one object per line.
2. Export a backup of the target scope to a private path **outside** the repository before making any changes.
3. Run the import via `import_memory` or `node scripts/buffymind.mjs import <scope> <file>` with `mode: "merge"` by default.
4. Inspect `{ entities, observations, relations, skippedLines }`. If `skippedLines > 0`, stop and report the invalid line numbers before continuing.

### Actions requiring explicit user approval

- Using `mode: "replace"` (`--replace`). Require both a verified fresh backup of the target scope and explicit confirmation from the user.
- Running `sync-index --rebuild` (not needed for normal imports).

### Actions requiring manual user interaction

- If the user wants to accelerate semantic vector backfill after a large import (instead of waiting for the 5-minute Cron Trigger), guide them to run from their own admin shell with `BUFFYMIND_MCP_URL`, `BUFFYMIND_MCP_TOKEN`, and `BUFFYMIND_MCP_ADMIN_TOKEN`:
  - `node scripts/buffymind.mjs index-status --scope <scope>`
  - `node scripts/buffymind.mjs sync-index --scope <scope> --limit 20` (repeat until `pendingUpserts` is `0`)

### Verification steps

1. Run one read-only `search_memory` query on the target scope.
2. Confirm keyword hits appear immediately. Note that newly upserted semantic vectors take 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`) to become visible in Vectorize.

### Expected final result

Report:
- Target scope and mode used (`merge` or `replace`).
- Backup file location (without printing private memory contents).
- Counts imported (`entities`, `observations`, `relations`, `skippedLines`).
- Whether `search_memory` returned `usedMode: "hybrid"` or fell back to `keyword`.

### Safety boundaries

- Never create Cloudflare resources, redeploy the Worker, or change Freebuff settings.
- Never ask for or print tokens in chat, and never print private memory contents unless the user explicitly asks.
- Never commit JSONL backups or exports to Git.
- Never run `mode: "replace"` without a fresh backup and explicit user confirmation.
