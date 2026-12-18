# 15 — Update the server

## Goal

Update the BuffyMind Worker code, schema or dependencies safely, keeping data and configuration.

## Prerequisites

- Repository updated locally.
- Wrangler authenticated (guide 03).
- Recent memory exports (guide 14).
- `server/wrangler.jsonc` configured with the real `database_id`.

## Steps

1. Export all scopes before the update.
2. Update the local repository (`git pull`).
3. Install dependencies from the lock file and run typecheck, tests and the local Workers runtime check.
4. If a new migration file exists, review it and apply migrations to the remote D1 database. `0002_hybrid_search.sql` adds FTS5, vector state and sync queues and enqueues existing observations for backfill; `0003_hardening.sql` is additive (schema version, retry exhaustion columns, `index_meta`).
5. For semantic search, add the `AI`, `VECTORIZE` and `triggers.crons` (`*/5 * * * *`) settings to `wrangler.jsonc`, create the Vectorize index if missing (`--dimensions=1024 --metric=cosine`), and keep `SEMANTIC_SEARCH_ENABLED` unset or `"true"`. Skip this step to stay keyword-only; existing installations without bindings keep working.
6. Deploy the Worker.
7. Check that `MCP_TOKEN` is still present and set the separate `MCP_ADMIN_TOKEN` for admin CLI maintenance.
8. Indexing runs automatically via `waitUntil` and the Cron Trigger. For a large existing database, optionally accelerate with the admin CLI `sync-index` in batches until `pendingUpserts` and `pendingDeletes` reach zero (guide 19).
9. In case of problems, roll back the Worker deployment. Migration 0003 is additive; database changes are not rolled back automatically.

## Commands

```bash
git pull
cd server
npm ci
npm run typecheck
npm test
npm run test:workers
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine # only if missing
npm run deploy
npx wrangler secret list
npx wrangler deployments list
```

Optional backfill acceleration after deploy (CLI, admin token required):

```bash
export BUFFYMIND_MCP_ADMIN_TOKEN="<admin token>"
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
```

Rollback to the previous Worker version:

```bash
cd server
npx wrangler rollback
```

## Expected result

- `npm run typecheck`, `npm test` and `npm run test:workers` pass.
- Migrations are applied or already up to date.
- Deploy completes and shows the Worker URL.
- Existing memory remains available and Freebuff still connects with the same token.
- After backfill, `index_status` shows `pendingUpserts: 0`, `pendingDeletes: 0` and `indexed` equal to `observations`.

## Common errors

- `Migration failed`: do not redeploy repeated changes. Read the D1 error, fix the migration in a new file if needed, and restore data from backup if the schema change affected it.
- `no such table: observations_fts` after update: migration 0002 not applied; hybrid `search_memory` fails until it is applied. `no such column: schema_version` / `no such table: index_meta`: migration 0003 not applied.
- `401` after update: secret missing; set it again with `npx wrangler secret put MCP_TOKEN`.
- `Tool index_status not found`: use the admin token (`MCP_ADMIN_TOKEN`), not the member token.
- Freebuff client error after update: check `/mcp` path and token; check the troubleshooting guide.
- `index_status` shows `enabled: false`: bindings missing or `SEMANTIC_SEARCH_ENABLED` disabled; keyword fallback still works.

## Rollback

- Code: `npx wrangler rollback`.
- Database: apply a new corrective migration; restore data from JSONL backup only if necessary (guide 13/16). Dropping the hybrid tables and triggers is described in guide 05; the original graph tables are untouched by migrations 0002 and 0003.
- Vectorize: disabling `SEMANTIC_SEARCH_ENABLED` or removing the bindings returns to keyword search; delete the Vectorize index only if you no longer need it.
- If the update changed Account Instructions or skill, restore them from `freebuff/` when you choose to update them.
