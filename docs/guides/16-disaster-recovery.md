# 16: Restore and Disaster Recovery

Recover BuffyMind after losing tokens, the Worker, D1, Vectorize, or Freebuff settings.

## A. Lost or compromised tokens

1. Rotate the affected secret(s) from `server/`:

```bash
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

2. Update the `Authorization: Bearer` header in Freebuff's `personal-memory` connector (for `MCP_TOKEN`) and any local CLI env vars. Old tokens stop working immediately.
3. Verify with `GET https://<worker-host>/identity` using `MCP_ADMIN_TOKEN`.

## B. Worker missing or misconfigured

1. Recreate `server/wrangler.jsonc` from `server/wrangler.jsonc.example` with the existing D1 `database_id` and Vectorize `index_name`.
2. Run `npm ci && npm run typecheck:all && npm run deploy` from `server/`.
3. Re-set `MCP_TOKEN` and `MCP_ADMIN_TOKEN` if missing, then verify `GET /identity`.

## C. D1 database lost

1. Create a replacement D1 database and update `database_id` in `server/wrangler.jsonc`:

```bash
cd server
npx wrangler d1 create buffymind-db
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

2. Restore each scope from your per-scope JSONL backups:

```bash
export BUFFYMIND_MCP_URL="https://<worker-host>/mcp"
export BUFFYMIND_MCP_TOKEN="<MCP_TOKEN>"
node scripts/buffymind.mjs import personal backup-personal.jsonl
node scripts/buffymind.mjs import professional backup-professional.jsonl
node scripts/buffymind.mjs import project backup-project.jsonl
```

3. FTS5 triggers rebuild the keyword index immediately during import. For semantic search, let the 5-minute Cron Trigger drain `vector_outbox`, or accelerate from an admin shell:

```bash
export BUFFYMIND_MCP_ADMIN_TOKEN="<MCP_ADMIN_TOKEN>"
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
```

Repeat `sync-index` until `pendingUpserts` is `0`. Allow 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`) for Vectorize visibility.

## D. Vectorize index lost or corrupted

D1 still holds all memories.

1. Recreate the index:

```bash
cd server
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

2. Trigger a full vector rebuild once (subject to the 10-minute `REBUILD_COOLDOWN_MS` cooldown), then drain batches:

```bash
node scripts/buffymind.mjs sync-index --rebuild --limit 20
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs index-status
```

## E. Freebuff configuration lost

Re-register the `personal-memory` Custom MCP ([Guide 08](08-freebuff-custom-mcp.md)), enable the skill from `freebuff/skills/personal-memory/SKILL.md` ([Guide 09](09-personal-memory-skill.md)), and restore the BuffyMind Account Instructions block ([Guide 10](10-account-instructions.md)), preserving all unrelated settings.

## Automated DR verification

`server/tests/backup-dr.test.ts` runs on every `npm test` and verifies 3-scope JSONL export, restore into an empty D1 database, graph equality, FTS5 search, vector rebuild, idempotent merge, and rollback compatibility.
