# Prompt: Recover BuffyMind

Use this prompt to diagnose and recover a broken BuffyMind setup (lost tokens, Worker misconfiguration, lost D1 database, corrupted Vectorize index, or lost Freebuff settings).

Copy everything below the separator into a new chat.

---

### Objective

Diagnose what is broken in an existing BuffyMind instance and restore only the affected component without disturbing healthy data or unrelated configurations.

### Minimum documentation to read

- `docs/guides/disaster-recovery.md`
- `docs/troubleshooting/TROUBLESHOOTING.md`
- `docs/guides/bootstrap-and-lifecycle.md` (only if the issue involves the bootstrap rule, policy flag, or legacy Freebuff instructions)

### Required inputs and prerequisites

Ask the user which symptom or failure occurred (if not already clear):
1. Lost or compromised `MCP_TOKEN` or `MCP_ADMIN_TOKEN`.
2. Worker missing or `server/wrangler.jsonc` misconfigured.
3. D1 database lost or missing migrations.
4. Vectorize index lost, corrupted, or stuck in `degraded` state.
5. Freebuff connector or bootstrap rule missing.

### Actions you can execute locally

1. Run read-only diagnostics first:
   - `node scripts/setup-bootstrap.mjs status`
   - From `server/`: `npx wrangler whoami`, `npx wrangler d1 list`, `npx wrangler d1 migrations list <database-name> --remote`, `npx wrangler deployments list`, `npx wrangler secret list`.
2. If the Worker is still reachable and any destructive recovery is needed, back up all three scopes to a private folder outside the repository first.
3. Execute only the local file or build steps needed for the diagnosed failure (for example recreating `server/wrangler.jsonc` from `server/wrangler.jsonc.example`, running `npm ci` + `npm run typecheck:all`, or running `node scripts/setup-bootstrap.mjs apply`).

### Actions requiring explicit user approval

Ask for explicit confirmation before running any mutating Cloudflare or data-restore command:
- Creating/deleting a D1 database or Vectorize index.
- Applying remote migrations or deploying/rolling back the Worker (`npm run deploy` / `npx wrangler rollback`).
- Importing backups (default to `merge`; require explicit confirmation and fresh backup for `replace`).
- Running `sync-index --rebuild` or `sync-index --retry-exhausted`.

### Actions requiring manual user interaction

1. Rotating secrets via `npx wrangler secret put MCP_TOKEN` or `npx wrangler secret put MCP_ADMIN_TOKEN` and updating the header in Freebuff's `personal-memory` connector.
2. Running admin CLI commands (`index-status`, `sync-index`) from a local shell with `BUFFYMIND_MCP_ADMIN_TOKEN` set.
3. Re-registering `personal-memory` in Freebuff or completing the one-time import (**Settings > Import setup > Scan again > Cursor > buffymind.mdc (Instructions) > Import**) if missing. Keep existing imports on conflict.
4. Resolving legacy Freebuff account instructions through official Freebuff UI controls or Freebuff support.

### Verification steps

1. Verify `GET https://<worker-host>/identity` returns HTTP `200` with `MCP_ADMIN_TOKEN` (and `404` with `MCP_TOKEN`).
2. Verify `node scripts/buffymind.mjs index-status` reports `ready` (or `indexing` draining cleanly, or `disabled` in keyword-only mode).
3. In a new Freebuff chat, verify `get_memory_policy` returns a valid response with `enabled: true` (unless intentionally opted out via `MEMORY_POLICY_ENABLED="false"`).

### Expected final result

Report:
- Root cause identified.
- Diagnostic checks run and changes made.
- Restored data counts and `index-status` summary (if applicable).
- Any remaining manual steps in Freebuff.

### Safety boundaries

- Diagnose before changing anything; touch only what is broken.
- Never ask for, print, or commit tokens, secrets, `server/wrangler.jsonc`, or real memory backups.
- Never automate Freebuff imports, call private Freebuff APIs, or bypass import conflicts.
- Never touch unrelated Workers, D1 databases, Vectorize indexes, Cursor rules, skills, connectors, or project instruction files.
