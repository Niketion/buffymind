# 16 — Restore and disaster recovery

## Goal

Recover BuffyMind after loss of the token, Worker, database or account configuration.

## Prerequisites

- Access to the Cloudflare account (or ability to create one).
- Latest JSONL backups of each scope if available.
- Repository with server code, skill and Account Instructions.
- Freebuff account access.

## Steps

Choose the scenario:

### A. Lost or compromised token

1. Generate a new token.
2. Run `npx wrangler secret put MCP_TOKEN` in `server/`.
3. Update the Bearer header of the Custom MCP `personal-memory` in Freebuff.
4. Update local script variables. Old token stops working immediately.

### B. Worker lost or misconfigured

1. Recreate `wrangler.jsonc` from `server/wrangler.jsonc.example` with the existing `database_id`.
2. Deploy with `npm run deploy`.
3. Set `MCP_TOKEN` again if the secret is missing.
4. Re-register the Custom MCP in Freebuff if the URL changed.

### C. D1 database lost

1. Create a new D1 database (`npx wrangler d1 create buffymind-db`), update `database_id` in `wrangler.jsonc`.
2. Apply migrations to the remote database.
3. Deploy the Worker and set `MCP_TOKEN`.
4. Import the latest backups for each scope with `mode: "merge"` (or `replace` on empty scopes).
5. Check with `search_nodes` in a chat.

### D. Freebuff account configuration lost

1. Register the Custom MCP `personal-memory` with the existing URL and token (guide 08).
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
npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler secret put MCP_TOKEN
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

## Expected result

- The Worker responds on `/mcp` with the valid token and rejects invalid tokens.
- Imported scopes contain the expected entities and relations.
- Freebuff has the Custom MCP, enabled skill and Account Instructions.
- New chats recall memory correctly.

## Common errors

- No backup available: data in a lost D1 database cannot be recovered unless Cloudflare D1 backups or Time Travel are available on the account; check the Cloudflare dashboard.
- Import result with `skippedLines > 0`: fix the backup lines and re-import with `merge`.
- Old `personal-memory-poc` server still enabled: disable or remove it in Freebuff to avoid confusion.

## Rollback

Recovery changes are additive except `replace` imports. Keep a private copy of backups before each restore. If the restored data is wrong, re-import a previous backup with `replace` on the affected scope.
