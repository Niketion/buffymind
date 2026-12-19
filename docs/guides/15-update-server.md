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
7. **Policy updates, deactivation, and reactivation:** memory rules live in `server/src/memory-policy.ts` and are served by `get_memory_policy` with `policyId`, `contract` (`buffymind-memory-policy/v1`), independent `version`, and `enabled`. After deploying the updated Worker, clients fetch the new policy on their next conversation. Do not reimport the Cursor bootstrap rule. Set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy to return `enabled: false` without reimporting; set it to `"true"` or remove it and redeploy to reactivate. D1 data stays intact. `MEMORY_POLICY_ENABLED` is a behavioral opt-out, not a server-side authorization boundary; disabling the optional skill alone does not deactivate an imported bootstrap. If your account uses the optional `personal-memory` skill ([Guide 09](09-personal-memory-skill.md)), update it only when the pointer itself changes; repository updates never modify your active Freebuff account automatically. Older imported bootstrap instructions remain compatible but lack the newest validation/duplicate-call safeguards until updated through the official UI. Fresh installations do not need legacy migration; existing accounts with legacy BuffyMind instructions follow [Guide 10](10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only). Functional uninstall is described in [Guide 18](18-uninstall.md).

## Rollback

Migrations `0003` through `0006` are additive or trigger-only, so rolling back Worker code is safe:

```bash
cd server
npx wrangler rollback
```

To disable semantic search without touching D1 data, set `SEMANTIC_SEARCH_ENABLED="false"` and redeploy. To deactivate or reactivate memory policy without touching D1 data or reimporting the bootstrap, set `MEMORY_POLICY_ENABLED="false"` or `"true"` and redeploy.
