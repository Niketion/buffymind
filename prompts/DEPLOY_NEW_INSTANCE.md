# Prompt: Deploy a New BuffyMind Instance

Use this prompt to provision a brand-new BuffyMind instance (Cloudflare Worker, D1 database, optional Vectorize index, and Freebuff integration) from scratch.

Do **not** use this prompt to connect a second computer to an existing instance; use [SETUP_NEW_DEVICE.md](SETUP_NEW_DEVICE.md) instead.

Copy everything below the separator into a new chat.

---

### Objective

Deploy a new BuffyMind instance from `https://github.com/Niketion/buffymind` on the Cloudflare Free plan, following the exact installation order in `docs/GETTING_STARTED.md`. Use the current repository as the source of truth.

### Minimum documentation to read

- `docs/GETTING_STARTED.md`
- `server/wrangler.jsonc.example`
- `docs/reference/configuration.md` (only if custom `vars` or keyword-only mode are requested)

### Required inputs and prerequisites

Before provisioning anything, confirm with the user:
- Whether they want the default hybrid search (D1 + Workers AI + Vectorize) or keyword-only mode (D1 FTS5 only).
- Target Cloudflare account (if they belong to more than one) and unused names for the Worker (`buffymind`), D1 database (`buffymind-db`), and Vectorize index (`buffymind-memory`).
- Prerequisites installed locally: Git, Node.js `>= 22.19.0`, npm, and Freebuff.

### Actions you can execute locally

1. Check `node -v`, `npm -v`, and `git --version`. Clone the repository if not already present.
2. Inside `server/`, run `npm ci` and check `npx wrangler --version`.
3. Run `npx wrangler whoami` to check Cloudflare authentication.
4. Run local checks from `server/`: `npm run typecheck:all`, `npm test`, and `npm run test:workers`. Stop if any check fails.
5. After user approval, copy `server/wrangler.jsonc.example` to `server/wrangler.jsonc`, insert the created D1 `database_id` (and remove `ai`, `vectorize`, and `triggers` only if keyword-only mode was requested). Keep `server/wrangler.jsonc` untracked.
6. From the repository root, run `node scripts/setup-bootstrap.mjs status` and `node scripts/setup-bootstrap.mjs apply` to create `~/.cursor/rules/buffymind.mdc` without touching unrelated rules.

### Actions requiring explicit user approval

Ask for explicit confirmation before running any command that creates or mutates Cloudflare resources:
1. `npx wrangler d1 create <database-name>`
2. `npx wrangler vectorize create <index-name> --dimensions=1024 --metric=cosine` (skip in keyword-only mode)
3. `npx wrangler d1 migrations apply <database-name> --remote`
4. `npm run deploy`

### Actions requiring manual user interaction

Guide the user to perform these steps directly (do not automate them or ask for secrets in chat):
1. Cloudflare account sign-up and `npx wrangler login` browser authorization (if not already authenticated).
2. Generating two distinct 32-byte random tokens locally, saving them in a password manager, and entering them into `npx wrangler secret put MCP_TOKEN` and `npx wrangler secret put MCP_ADMIN_TOKEN`.
3. Registering the Custom MCP connector `personal-memory` in Freebuff (`https://<your-worker>.workers.dev/mcp` with `Authorization: Bearer <MCP_TOKEN>`) and confirming the 13 ordinary tools (including `get_memory_policy`) are enabled while `index_status` and `sync_index` are absent.
4. One-time manual import in Freebuff: **Settings > Import setup > Import again (if shown) > Scan again > Cursor > buffymind.mdc (Instructions) > Import**. If Freebuff reports already imported or a conflict, keep the existing import.

### Verification steps

1. Have the user verify `GET https://<your-worker>.workers.dev/identity` with `MCP_ADMIN_TOKEN` (expect HTTP `200` JSON with `service: "buffymind"`) and confirm `MCP_TOKEN` gets HTTP `404`.
2. In a new Freebuff chat without mentioning BuffyMind, verify `get_memory_policy` is called once on `personal-memory` and returns `enabled: true`.
3. Optionally test save and recall across two chats using a synthetic preference.

### Expected final result

Return a concise summary containing:
- Worker URL, D1 database name, Vectorize index name (or keyword-only).
- Migrations applied (`0001` through `0006`).
- Verification results (`/identity`, `get_memory_policy`, `setup-bootstrap.mjs` state).
- Any remaining manual steps for the user in Freebuff.

### Safety boundaries

- Never ask for, print, log, or commit `MCP_TOKEN`, `MCP_ADMIN_TOKEN`, `CLOUDFLARE_API_TOKEN`, or `server/wrangler.jsonc`.
- Never automate Freebuff imports, call private Freebuff APIs, or rename `buffymind.mdc` to bypass an import conflict.
- Never modify existing unrelated Cloudflare resources, Cursor rules, skills, or Freebuff connectors.
- Stay on the Cloudflare Free plan (no Durable Objects, KV, R2, or Queues). Do not edit server source code or run benchmarks.
