# Prompt: Recover BuffyMind

Copy everything below the separator into a new Freebuff chat to diagnose and recover an existing BuffyMind instance.

---

Diagnose and recover a broken BuffyMind v1.2.0 setup using `https://github.com/Niketion/buffymind` as the source of truth. Diagnose first, then change only what is broken. Do not repeat discovery, PoC work, or benchmarks.

Read first:
- `README.md`
- `docs/guides/10-bootstrap-instructions.md`
- `docs/guides/16-disaster-recovery.md`
- `docs/guides/19-hybrid-search.md`
- `docs/reference/configuration.md`
- `docs/troubleshooting/TROUBLESHOOTING.md`
- `prompts/SETUP_NEW_DEVICE.md`

Identify which failure applies (ask the user if unclear):

1. **Lost or compromised `MCP_TOKEN` or `MCP_ADMIN_TOKEN`.**
   - Rotate the affected secret via `npx wrangler secret put MCP_TOKEN` and/or `npx wrangler secret put MCP_ADMIN_TOKEN` from `server/`.
   - Update the `Authorization: Bearer` header in the Freebuff `personal-memory` connector (for `MCP_TOKEN`) and any local CLI env vars. Never print tokens.
   - Verify with `GET https://<worker-host>/identity` using `MCP_ADMIN_TOKEN`.
2. **Worker missing or misconfigured.**
   - Recreate `server/wrangler.jsonc` from `server/wrangler.jsonc.example` pointing to the existing D1 `database_id` and Vectorize `index_name`.
   - Run `npm ci`, `npm run typecheck:all`, and `npm run deploy` from `server/`.
   - Re-set `MCP_TOKEN` and `MCP_ADMIN_TOKEN` if missing, then verify `GET /identity`.
3. **D1 database lost.**
   - Create a replacement D1 database (`npx wrangler d1 create <database-name>`), update `server/wrangler.jsonc`, and apply all migrations (`0001` through `0006`) with `npx wrangler d1 migrations apply <database-name> --remote`.
   - Deploy the Worker, verify secrets and `GET /identity`, then restore each scope (`personal`, `professional`, `project`) from JSONL backups using `mode: "merge"` (guide 13).
   - Drain pending vector upserts via admin CLI (`node scripts/buffymind.mjs sync-index --limit 20`) and check `index-status` (allow 90 to 180 seconds for Vectorize visibility).
4. **Vectorize index lost, corrupted, or stuck (`degraded` / exhausted retries).**
   - D1 still holds all memory data. If the Vectorize index was deleted, recreate it (`npx wrangler vectorize create <index-name> --dimensions=1024 --metric=cosine`) and redeploy if the name changed.
   - From an admin shell (`BUFFYMIND_MCP_URL` + `BUFFYMIND_MCP_ADMIN_TOKEN`), run `node scripts/buffymind.mjs index-status`.
   - For exhausted rows after a transient outage, run `node scripts/buffymind.mjs sync-index --retry-exhausted --limit 20`.
   - After recreating the Vectorize index or changing the embedding model, run `node scripts/buffymind.mjs sync-index --rebuild --limit 20` once (subject to the 10-minute `REBUILD_COOLDOWN_MS` cooldown), then repeat `sync-index --limit 20` until `pendingUpserts` is `0`.
5. **Freebuff configuration lost or bootstrap missing.**
   - Restore the remote Custom MCP `personal-memory` (Guide 08), preserving unrelated connectors.
   - Run `node scripts/setup-bootstrap.mjs status` then `node scripts/setup-bootstrap.mjs apply` to ensure only `~/.cursor/rules/buffymind.mdc` is present and valid. The script preserves unrelated rules and refuses to overwrite unrelated files.
   - If the bootstrap is not already imported, guide the user through **Freebuff Settings → Import setup → Import again (if shown) → Scan again → Cursor → buffymind.mdc (Instructions) → Import**. Use only the official interface. If the import still exists or reports a conflict, keep it; do not rename the file or create a duplicate source.
   - The `personal-memory` skill is optional; restore it from `freebuff/skills/personal-memory/SKILL.md` only if the user wants it.
   - Verify `get_memory_policy` on `personal-memory` returns a valid object with `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, non-empty `version` and `policy`, and `enabled: true` in a new chat. If the connector is unavailable or disabled, the tool is missing or fails, the response is malformed/incomplete/incompatible, or the policy returns `enabled: false`, the agent skips all BuffyMind memory operations, continues normally, does not retry, and does not automatically substitute another memory server; unrelated MCP integrations and explicit user requests remain allowed.
   - Temporary deactivation uses the connector toggle, `MEMORY_POLICY_ENABLED="false"` plus redeploy, and optionally the optional skill toggle; disabling the skill alone does not deactivate an imported bootstrap. `MEMORY_POLICY_ENABLED` is a behavioral opt-out, not a server-side authorization boundary. Functional uninstall also runs `node scripts/setup-bootstrap.mjs remove` and preserves D1 and Cloudflare resources by default; reactivation does not need a bootstrap reimport unless account instructions were removed ([Guide 18](docs/guides/18-uninstall.md)).
   - Fresh installations do not need legacy migration. If older BuffyMind account instructions remain on an existing account, back them up privately and resolve them only through official Freebuff UI controls or support; never call private Freebuff APIs.

Rules:
- If the server is reachable, export all three scopes before any destructive action or import.
- Prefer `mode: "merge"`; use `mode: "replace"` only with a fresh backup and explicit confirmation.
- Never commit secrets, `wrangler.jsonc` with real IDs, memory exports, or backups.
- Never touch unrelated Workers, D1 databases, Vectorize indexes, Cursor rules, skills, connectors, or project instruction files.
- Never call private Freebuff APIs or bypass the official import flow.
- Use only the `personal-memory` MCP server for BuffyMind memory operations. When BuffyMind is unavailable or disabled, do not automatically substitute another memory server; unrelated MCP integrations and explicit user requests remain allowed.
- Report: root cause, checks performed, changes made, restored data summary, `index-status` state, and any remaining manual steps. Never print secrets or memory contents.
