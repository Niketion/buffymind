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

1. Re-register the `personal-memory` Custom MCP ([Guide 08](08-freebuff-custom-mcp.md)), preserving all unrelated connectors.
2. Create the local Cursor bootstrap rule without overwriting anything else:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

3. Import it once through **Settings → Import setup → Import again (if shown) → Scan again → Cursor → buffymind.mdc (Instructions) → Import** ([Guide 10](10-bootstrap-instructions.md)). If the import still exists, keep it; do not rename or recreate the file to bypass a conflict. Fresh installations do not need legacy migration. If the account still has older BuffyMind account instructions, back them up privately and resolve them only through official Freebuff UI or support; never use private Freebuff APIs from this repository.
4. The optional `personal-memory` skill can be restored from `freebuff/skills/personal-memory/SKILL.md` ([Guide 09](09-personal-memory-skill.md)); it is not required for the bootstrap rule.
5. Open a new chat and confirm `get_memory_policy` is called once on `personal-memory` and returns a valid response with `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, non-empty `version` and `policy`, and `enabled: true` (or `enabled: false` if the server is temporarily deactivated). If the connector is unavailable or disabled, the tool is missing or fails, the response is malformed/incomplete/incompatible, or the policy returns `enabled: false`, the agent skips BuffyMind memory operations, continues normally, does not retry, and does not automatically substitute another memory server; unrelated MCP integrations and explicit user requests remain allowed. `MEMORY_POLICY_ENABLED` is a behavioral opt-out, not a server-side authorization boundary.

## F. Deactivation, uninstall, and reactivation

- **Temporary deactivation:** Disable or remove the `personal-memory` connector and disable the optional skill in Freebuff, or set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy. D1 data stays untouched. Imported account instructions may remain but are functionally inactive, and no bootstrap reimport is needed.
- **Functional uninstall:** Disable or remove the connector and optional skill, then run `node scripts/setup-bootstrap.mjs remove` to delete only the managed local `~/.cursor/rules/buffymind.mdc`. Preserve D1 data and Cloudflare resources by default. See [Guide 18](18-uninstall.md).
- **Reactivation:** Enable the connector and optional skill, set `MEMORY_POLICY_ENABLED="true"` or remove the variable, and redeploy. No bootstrap reimport is needed unless the account-side instructions were removed through Freebuff support.
- **Legacy migration:** Existing installations with older BuffyMind account instructions or an outdated skill follow [Guide 10](10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only). Fresh installations skip it.

## Automated DR verification

`server/tests/backup-dr.test.ts` runs on every `npm test` and verifies 3-scope JSONL export, restore into an empty D1 database, graph equality, FTS5 search, vector rebuild, idempotent merge, and rollback compatibility.
