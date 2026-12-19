# Update and Rollback

Upgrade your BuffyMind Worker, dependencies, and D1 schema without losing stored memories.

## Update steps

1. **Back up all three scopes** before upgrading ([Import and Export](import-and-export.md#export-and-backup)).
2. **Pull updates, install dependencies, and run local checks:**

```bash
git pull
cd server
npm ci
npm run typecheck:all
npm test
npm run test:workers
```

3. **Check and apply pending D1 migrations (`0001` through `0006`):**

```bash
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 migrations apply buffymind-db --remote
```

Replace `buffymind-db` if your D1 database uses a different name.

4. **Optional (upgrading from keyword-only to hybrid search):** Create the Vectorize index and copy the `triggers`, `vars`, `ai`, and `vectorize` blocks from `server/wrangler.jsonc.example` into your local `server/wrangler.jsonc` ([Hybrid Search Operations](hybrid-search-operations.md)):

```bash
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

5. **Deploy and verify secrets and `/identity`:**

```bash
npm run deploy
npx wrangler secret list
```

Verify `/identity` with your admin token:

Windows PowerShell:

```powershell
Invoke-RestMethod -Uri "https://<your-worker>.workers.dev/identity" -Headers @{ Authorization = "Bearer <MCP_ADMIN_TOKEN>" }
```

macOS and Linux:

```bash
curl -H "Authorization: Bearer <MCP_ADMIN_TOKEN>" https://<your-worker>.workers.dev/identity
```

If `MCP_ADMIN_TOKEN` is not set yet, add it with `npx wrangler secret put MCP_ADMIN_TOKEN`.

6. **Memory policy updates:** After deploying the updated Worker, Freebuff clients automatically receive the latest memory policy on their next `get_memory_policy` call. Do **not** reimport the Cursor bootstrap rule. If you use the optional `personal-memory` skill, update it manually only when `freebuff/skills/personal-memory/SKILL.md` changes; repository updates never modify your Freebuff account automatically. See [Bootstrap and Lifecycle](bootstrap-and-lifecycle.md) for backward-compatibility notes and legacy migration.

## Rollback

Migrations `0003` through `0006` are additive or trigger-only, so rolling back Worker code is safe without reverting D1 schema changes:

```bash
cd server
npx wrangler deployments list
npx wrangler rollback
```

Other safe toggles without deleting data:
- **Disable semantic search:** Set `SEMANTIC_SEARCH_ENABLED="false"` in `server/wrangler.jsonc` and redeploy.
- **Pause memory behavior:** Set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy (behavioral opt-out only; see [Bootstrap and Lifecycle](bootstrap-and-lifecycle.md#temporary-deactivation)).
