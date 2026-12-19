# Disaster Recovery

Use this guide to recover BuffyMind after losing access tokens, the Worker configuration, the D1 database, the Vectorize index, or Freebuff settings.

If you want an AI agent to assist with diagnosis and recovery, see [prompts/RECOVERY.md](../../prompts/RECOVERY.md).

If the Worker is still reachable before you make destructive changes, export all three scopes first ([Import and Export](import-and-export.md#export-and-backup)).

## A. Lost or compromised tokens

1. Generate new 32-byte random tokens and store them in your password manager:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

2. Rotate the affected secrets from `server/`:

```bash
cd server
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

3. Update the `Authorization: Bearer` header in Freebuff's `personal-memory` connector (for `MCP_TOKEN`) and any local CLI environment variables. Old tokens stop working immediately.
4. For an emergency lock, run `npx wrangler secret delete MCP_TOKEN`. All `/mcp` requests immediately return HTTP `401`.
5. Verify with `GET https://<your-worker>.workers.dev/identity` using `MCP_ADMIN_TOKEN`.

## B. Worker missing or misconfigured

1. Recreate `server/wrangler.jsonc` from `server/wrangler.jsonc.example` pointing to your existing D1 `database_id` (find it via `npx wrangler d1 list`) and Vectorize `index_name`.
2. From `server/`, run:

```bash
npm ci
npm run typecheck:all
npm run deploy
```

3. Re-set `MCP_TOKEN` and `MCP_ADMIN_TOKEN` if missing, then verify `GET /identity`.

## C. D1 database lost

1. Create a replacement D1 database, update `database_id` in `server/wrangler.jsonc`, apply all migrations (`0001` through `0006`), deploy, and set secrets:

```bash
cd server
npx wrangler d1 create buffymind-db
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

2. Restore each scope from your per-scope JSONL backups (`BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` set in your shell):

```bash
node scripts/buffymind.mjs import personal ../buffymind-backups/backup-personal.jsonl
node scripts/buffymind.mjs import professional ../buffymind-backups/backup-professional.jsonl
node scripts/buffymind.mjs import project ../buffymind-backups/backup-project.jsonl
```

3. FTS5 triggers rebuild keyword search immediately during import. For semantic search, let the 5-minute Cron Trigger drain `vector_outbox`, or accelerate from an admin shell (`BUFFYMIND_MCP_ADMIN_TOKEN` set):

```bash
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
```

Repeat `sync-index --limit 20` until `pendingUpserts` reaches `0`. Allow 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`) for Vectorize visibility.

## D. Vectorize index lost or corrupted

All memory text remains safe in D1.

1. Recreate the Vectorize index:

```bash
cd server
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

2. Trigger a full vector rebuild once from an admin shell (subject to the 10-minute `REBUILD_COOLDOWN_MS` cooldown), then drain batches until `pendingUpserts` is `0`:

```bash
node scripts/buffymind.mjs sync-index --rebuild --limit 20
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs index-status
```

## E. Freebuff configuration lost

1. Re-register the `personal-memory` Custom MCP connector in Freebuff ([Getting Started, Steps 15 and 16](../GETTING_STARTED.md#15-register-personal-memory-in-freebuff)), preserving unrelated connectors.
2. Recreate the local bootstrap rule from the repository root:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

3. If the bootstrap is not already imported on your Freebuff account, import it once through **Settings > Import setup > Import again (if shown) > Scan again > Cursor > buffymind.mdc (Instructions) > Import**. If Freebuff reports a conflict or already imported, keep the existing import.
4. Optionally restore the `personal-memory` skill from `freebuff/skills/personal-memory/SKILL.md` if you use it.
5. Start a new chat and confirm `get_memory_policy` is called once on `personal-memory` and returns `enabled: true`.

For deactivation, uninstall, reactivation, or legacy account instructions, see [Bootstrap and Lifecycle](bootstrap-and-lifecycle.md) and [Deactivate, Uninstall, and Reactivate](uninstall.md).

## Automated DR verification

`server/tests/backup-dr.test.ts` runs on every `npm test` and verifies 3-scope JSONL export, restore into an empty D1 database, graph equality, FTS5 search, vector rebuild, idempotent merge, and rollback compatibility.
