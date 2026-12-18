# 16 — Restore and disaster recovery

## Goal

Recover BuffyMind after loss of the token, Worker, database or account configuration, including the derived FTS5 and vector indexes.

## Prerequisites

- Access to the Cloudflare account (or ability to create one).
- Latest JSONL backups of each scope if available (guide 14).
- Repository with server code, migrations, skill and Account Instructions.
- Freebuff account access.

## Steps

Choose the scenario:

### A. Lost or compromised token

1. Generate a new token.
2. Run `npx wrangler secret put MCP_TOKEN` in `server/` (and rotate `MCP_ADMIN_TOKEN` if it existed).
3. Update the Bearer header of the Custom MCP `personal-memory` in Freebuff and local script variables (`BUFFYMIND_MCP_TOKEN`, `BUFFYMIND_MCP_ADMIN_TOKEN`).
4. Old token stops working immediately.

### B. Worker lost or misconfigured

1. Recreate `wrangler.jsonc` from `server/wrangler.jsonc.example` with the existing `database_id` and the desired bindings/triggers.
2. Deploy with `npm run deploy`.
3. Set `MCP_TOKEN` and `MCP_ADMIN_TOKEN` again if secrets are missing.
4. Re-register the Custom MCP in Freebuff if the URL changed.

### C. D1 database lost

1. Create a new D1 database (`npx wrangler d1 create buffymind-db`), update `database_id` in `wrangler.jsonc`.
2. Apply all migrations (`0001`, `0002`, `0003`) to the remote database.
3. Deploy the Worker and set `MCP_TOKEN` and `MCP_ADMIN_TOKEN`.
4. Import the latest backups for each scope with `mode: "merge"` (or `replace` on empty scopes). Use `export-all` backups (one JSONL file per scope).
5. Restore is automatic for text search: FTS5 triggers rebuild the keyword index while data is inserted.
6. Restore semantic search: wait for `ctx.waitUntil` + Cron Trigger, or run the admin CLI in bounded batches until `pendingUpserts` and `pendingDeletes` are `0`:

   ```bash
   export BUFFYMIND_MCP_URL="https://<worker>/mcp"
   export BUFFYMIND_MCP_TOKEN="<token>"
   export BUFFYMIND_MCP_ADMIN_TOKEN="<admin token>"
   node scripts/buffymind.mjs index-status
   node scripts/buffymind.mjs sync-index --limit 20
   ```

7. If the Vectorize index also exists for staging/new DB, create it with `--dimensions=1024 --metric=cosine` before deploying semantic search; otherwise keyword search works immediately and hybrid falls back to keyword.
8. Check with `search_nodes` and `search_memory` in a chat.

### D. Freebuff account configuration lost

1. Register the Custom MCP `personal-memory` with the existing URL and member token (guide 08).
2. Create/enable the skill `personal-memory` from `freebuff/skills/personal-memory/SKILL.md` (guide 09).
3. Apply Account Instructions from `freebuff/account-instructions.md` (guide 10).
4. Preserve any other existing skills and instructions.

## Commands

```bash
cd server
cp wrangler.jsonc.example wrangler.jsonc
# insert database_id
npm ci
npm run typecheck
npm test
npm run test:workers
npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
npm run deploy
```

Restore data after the Worker is active:

```bash
export BUFFYMIND_MCP_URL="https://<worker>/mcp"
export BUFFYMIND_MCP_TOKEN="<token>"
node scripts/buffymind.mjs import personal backup-personal.jsonl
node scripts/buffymind.mjs import professional backup-professional.jsonl
node scripts/buffymind.mjs import project backup-project.jsonl
```

## Verification (also covered by the local disaster recovery test)

The local test `server/tests/backup-dr.test.ts` runs on every `npm test` and checks:

- export of all three scopes in unchanged JSONL format;
- restore into a fresh empty database;
- equality of entities, observations and relations (Knowledge Graph structure);
- FTS5 keyword search after restore without manual index rebuild;
- vector index rebuild from restored observations;
- merge re-import creates no duplicates;
- rollback compatibility of the additive `0003_hardening.sql` schema.

After a real restore, verify `index_status` shows `pendingUpserts: 0`, `pendingDeletes: 0`, and `indexed` equal to the observation count for the active model/schema. If FTS5 was repaired manually, run `INSERT INTO observations_fts(observations_fts) VALUES ('rebuild');`.

## Expected result

- The Worker responds on `/mcp` with the valid token and rejects invalid tokens.
- Imported scopes contain the expected entities, observations and relations.
- Keyword search works immediately; semantic search recovers after sync/cron.
- Freebuff has the Custom MCP, enabled skill and Account Instructions.
- New chats recall memory correctly.

## Common errors

- No backup available: data in a lost D1 database cannot be recovered unless Cloudflare D1 backups or Time Travel are available on the account; check the Cloudflare dashboard.
- Import result with `skippedLines > 0`: fix the backup lines and re-import with `merge`.
- Old `personal-memory-poc` server still enabled: disable or remove it in Freebuff to avoid confusion.
- `403`/`not found` for admin commands: use `BUFFYMIND_MCP_ADMIN_TOKEN`; member tokens do not expose maintenance tools.
- `no such table: index_meta`: migration `0003_hardening.sql` not applied.

## Rollback

Recovery changes are additive except `replace` imports. Keep a private copy of backups before each restore. If the restored data is wrong, re-import a previous backup with `replace` on the affected scope. To roll back the Worker code use `npx wrangler rollback`; the expanded schema stays compatible. Do not drop tables or indexes on a live database without explicit backup and approval.
