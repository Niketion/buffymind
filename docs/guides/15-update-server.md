# 15: Update the Server

Upgrade BuffyMind Worker code, dependencies, and D1 migrations without losing stored memories.

## Steps

1. Export all three scopes before upgrading ([Guide 14](14-export-backup.md)).
2. Pull updates, install dependencies, and run local verification:

```bash
git pull
cd server
npm ci
npm run typecheck:all
npm test
npm run test:workers
```

3. Apply pending remote D1 migrations (`0001` through `0006`):

```bash
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 migrations apply buffymind-db --remote
```

4. If enabling semantic search on an older keyword-only instance, create the Vectorize index and add `ai`, `vectorize`, `triggers`, and `vars` from `server/wrangler.jsonc.example` to your local `server/wrangler.jsonc` ([Guide 19](19-hybrid-search.md)):

```bash
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

5. Deploy and verify secrets + `/identity`:

```bash
npm run deploy
npx wrangler secret list
curl -H "Authorization: Bearer <MCP_ADMIN_TOKEN>" https://<worker-host>/identity
```

6. If `MCP_ADMIN_TOKEN` is not set yet, add it (`npx wrangler secret put MCP_ADMIN_TOKEN`).
7. Update your Freebuff skill (`freebuff/skills/personal-memory/SKILL.md`) and Account Instructions (`freebuff/account-instructions.md`) if they changed ([Guides 09](09-personal-memory-skill.md) and [10](10-account-instructions.md)). Repository updates never modify your active Freebuff account automatically.

## Rollback

Migrations `0003` through `0006` are additive or trigger-only, so rolling back Worker code is safe:

```bash
cd server
npx wrangler rollback
```

To disable semantic search without touching D1 data, set `SEMANTIC_SEARCH_ENABLED="false"` and redeploy.
