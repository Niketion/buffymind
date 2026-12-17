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
3. Install dependencies from the lock file.
4. Run the TypeScript check.
5. If a new migration file exists, review it and apply migrations to the remote D1 database.
6. Deploy the Worker.
7. Check that the secret `MCP_TOKEN` is still present.
8. In case of problems, roll back the Worker deployment. Database changes are not rolled back automatically.

## Commands

```bash
git pull
cd server
npm ci
npm run typecheck
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret list
npx wrangler deployments list
```

Rollback to the previous Worker version:

```bash
cd server
npx wrangler rollback
```

## Expected result

- `npm run typecheck` passes.
- Migrations are applied or already up to date.
- Deploy completes and shows the Worker URL.
- Existing memory remains available and Freebuff still connects with the same token.

## Common errors

- `Migration failed`: do not redeploy repeated changes. Read the D1 error, fix the migration in a new file if needed, and restore data from backup if the schema change affected it.
- `401` after update: secret missing; set it again with `npx wrangler secret put MCP_TOKEN`.
- Freebuff client error after update: check `/mcp` path and token; check the troubleshooting guide.

## Rollback

- Code: `npx wrangler rollback`.
- Database: apply a new corrective migration; restore data from JSONL backup only if necessary (guide 13/16).
- If the update changed Account Instructions or skill (it should not), restore them from `freebuff/`.
