# Prompt: Deploy a New BuffyMind Instance

Copy everything below the separator into a new Freebuff chat to provision a new, independent BuffyMind instance (Cloudflare Worker, D1 database, and optional Vectorize index). Do not use this prompt to connect another device to an existing instance; use [SETUP_NEW_DEVICE.md](SETUP_NEW_DEVICE.md) instead.

---

Deploy a new BuffyMind v1.2.0 instance from `https://github.com/Niketion/buffymind` on the Cloudflare Free plan. Treat the repository code and docs as the source of truth. Do not repeat discovery or PoC work.

Read first:
- `README.md`
- `server/wrangler.jsonc.example`
- `docs/guides/01-prerequisites.md` through `docs/guides/10-bootstrap-instructions.md`
- `docs/guides/19-hybrid-search.md`
- `docs/reference/configuration.md`
- `docs/reference/mcp-tools.md`
- `docs/troubleshooting/TROUBLESHOOTING.md`

Execute in order, asking the user only for missing values:

1. **Verify prerequisites.** Check Git, Node.js `>= 22.19.0` (24 LTS recommended), and npm. Run `npm ci` inside `server/` to install dependencies including the pinned Wrangler version. Do not install system packages without consent.
2. **Verify Cloudflare auth.** Run `npx wrangler whoami` from `server/`. If not authenticated, guide the user through `npx wrangler login` or a session-only `CLOUDFLARE_API_TOKEN` environment variable. Never write tokens to files.
3. **Run local checks.** From `server/`, run `npm run typecheck:all`, `npm test`, and `npm run test:workers`. Stop and report if any check fails.
4. **Provision Cloudflare resources.** Confirm the target Cloudflare account and unused names for the Worker, D1 database, and Vectorize index:
   - Create D1: `npx wrangler d1 create <database-name>`
   - For hybrid search (default), create Vectorize: `npx wrangler vectorize create <index-name> --dimensions=1024 --metric=cosine`
   - Copy `server/wrangler.jsonc.example` to `server/wrangler.jsonc`. Set the Worker `name`, `d1_databases[0].database_name`, `d1_databases[0].database_id`, and `vectorize[0].index_name`.
   - Keep the v1.2.0 defaults in `vars`: `MEMORY_POLICY_ENABLED="true"`, `SEMANTIC_SEARCH_ENABLED="true"`, `SEMANTIC_MIN_SCORE="0.50"`, `SYNC_BATCH_SIZE="10"`, `CRON_BATCH_SIZE="10"`, `SYNC_MAX_ATTEMPTS="8"`, `VECTORIZE_VISIBILITY_WINDOW_MS="180000"`, `REBUILD_COOLDOWN_MS="600000"`, and Cron Trigger `*/5 * * * *`. `MEMORY_POLICY_ENABLED="false"` is a behavioral opt-out that returns `enabled: false` without reimporting the bootstrap; it is not a server-side authorization boundary.
   - If the user requests keyword-only mode, remove the `ai`, `vectorize`, and `triggers` blocks from `server/wrangler.jsonc`.
   - Keep `server/wrangler.jsonc` untracked (never commit it).
5. **Apply all D1 migrations.** Run `npx wrangler d1 migrations apply <database-name> --remote` and confirm migrations `0001_init.sql` through `0006_entity_type_reindex.sql` are applied.
6. **Deploy and set secrets.**
   - Run `npm run deploy` from `server/` and record the `workers.dev` URL.
   - Set `MCP_TOKEN` (`npx wrangler secret put MCP_TOKEN`) for ordinary Freebuff memory access.
   - Set a separate `MCP_ADMIN_TOKEN` (`npx wrangler secret put MCP_ADMIN_TOKEN`) for admin CLI maintenance (`index_status`, `sync_index`, `GET /identity`).
   - Use random tokens of at least 32 bytes entered via the local prompt and stored in a password manager. Never print them.
7. **Verify deployment identity, policy, and index status.**
   - Check `GET https://<worker-host>/identity` with `Authorization: Bearer <MCP_ADMIN_TOKEN>` (expect HTTP 200 JSON with `service: "buffymind"`). Confirm that `MCP_TOKEN` receives HTTP 404 on `/identity`.
   - Verify `get_memory_policy` on `/mcp` with the member token returns a valid object with `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, non-empty `version` and `policy` text, and `enabled: true`.
   - Check index status via `node scripts/buffymind.mjs index-status` using `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_ADMIN_TOKEN` in the shell environment.
8. **Configure Freebuff.**
   - Register remote Custom MCP `personal-memory` with URL `https://<worker-host>/mcp` and header `Authorization: Bearer <MCP_TOKEN>`.
   - From the repository root, run `node scripts/setup-bootstrap.mjs status` and then `node scripts/setup-bootstrap.mjs apply`. It creates only `~/.cursor/rules/buffymind.mdc` with `alwaysApply: true` and never overwrites unrelated rules.
   - Guide the user through the one-time official import: **Freebuff Settings → Import setup → Import again (if shown) → Scan again → Cursor → buffymind.mdc (Instructions) → Import**. The agent must not call private Freebuff APIs. If the UI reports a conflict or already imported, keep the existing import; never rename the file or create a duplicate source to bypass the conflict.
   - The `personal-memory` account skill from `freebuff/skills/personal-memory/SKILL.md` is optional ([Guide 09](docs/guides/09-personal-memory-skill.md)); it is not required when the bootstrap rule is imported.
   - This is a fresh installation; do not run any legacy migration procedure. The bootstrap checks that `personal-memory` is available and enabled, calls `get_memory_policy` once, and follows it only for a valid response with the expected `policyId`, supported `contract`, non-empty `policy`/`version`, and `enabled: true`. If the connector is unavailable or disabled, `get_memory_policy` is missing or fails, the response is malformed/incomplete/incompatible, or the policy returns `enabled: false`, the assistant must skip all BuffyMind memory operations, continue normally, not retry, and not automatically substitute another memory server; unrelated MCP integrations and explicit user requests remain allowed. Disabling the optional skill alone does not deactivate an imported bootstrap.
   - Preserve all unrelated Cursor rules, skills, connectors, project instruction files, and account settings. Use only Freebuff UI controls for imports and configuration. If the account already has older BuffyMind account instructions, keep existing imports and report the legacy account instructions as needing official Freebuff support or UI resolution; never call private Freebuff APIs.
9. **Optional import.** Do not import real memory unless requested. If requested, follow `prompts/IMPORT_EXISTING_MEMORY.md` with `mode: "merge"`. After a large import, an admin may drain the vector queue in bounded batches (`node scripts/buffymind.mjs sync-index --limit 20`) instead of waiting for the 5-minute Cron Trigger.
10. **Final report.** Output: Worker URL, D1 database name, Vectorize index name (or keyword-only), applied migrations (`0001` to `0006`), `GET /identity` check result, `get_memory_policy` check result including `enabled`, local Cursor rule state, Freebuff items configured, policy deactivation and functional uninstall options, and any remaining manual import steps. Never print tokens or memory contents.

Constraints:
- Cloudflare Free plan only (no Durable Objects, KV, R2, or Queues).
- Do not modify existing Workers, D1 databases, Vectorize indexes, unrelated Cursor rules, skills, connectors, or Freebuff settings.
- Use only Freebuff's official user-facing import flow. Never invoke private Freebuff APIs.
- Do not edit server code or run benchmarks/load tests.
