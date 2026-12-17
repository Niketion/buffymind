# Prompt — Restore BuffyMind after a failure

Copy this prompt into a new Freebuff session to recover an existing BuffyMind setup.

---

You are helping the user recover BuffyMind after a failure. Use the repository `https://github.com/Niketion/buffymind` as the source of truth. Do not repeat discovery, PoC, reverse engineering or benchmarks. Diagnose first, then change only the minimum needed.

Read:

- `README.md`
- `docs/guides/16-disaster-recovery.md`
- `docs/guides/17-troubleshooting.md`
- `docs/reference/configuration.md`
- `docs/troubleshooting/TROUBLESHOOTING.md`
- `prompts/SETUP_NEW_DEVICE.md`

Ask the user which problem occurred (if not already clear):

1. **Lost or compromised MCP token**: rotate `MCP_TOKEN` in Cloudflare (`npx wrangler secret put MCP_TOKEN`), update the Bearer header of Custom MCP `personal-memory` in Freebuff, update local script environment variables. Do not print the token.
2. **Worker missing or misconfigured**: recreate `server/wrangler.jsonc` from `wrangler.jsonc.example` with the existing `database_id`, run `npm ci`, `npm run typecheck`, `npx wrangler secret put MCP_TOKEN` if needed, `npm run deploy`.
3. **D1 database lost**: create a new D1 database, update `database_id`, apply migrations (`npx wrangler d1 migrations apply buffymind-db --remote`), deploy the Worker, set `MCP_TOKEN`, register the Custom MCP, then import the latest per-scope backups with `mode: "merge"` using guide 13.
4. **Freebuff configuration lost**: register the remote Custom MCP `personal-memory`, create/enable skill `personal-memory` from `freebuff/skills/personal-memory/SKILL.md`, apply Account Instructions from `freebuff/account-instructions.md` with the verified GET/PUT mechanism. Preserve other instructions, skills and integrations.
5. **Skill or instructions not loaded**: check skill `enabled` state, description, instructions, and Account Instructions presence. Fix only missing items.

Rules:

- Back up current data (export all scopes) before any import or destructive operation, when the server is reachable.
- Never use `replace` unless restoring an export into the same scope and the user confirms; prefer `merge`.
- Never write tokens, secrets, real memory files or backups into the repository.
- Never delete other Workers, D1 databases, skills, integrations or account instructions.
- Do not use `personal-memory-poc` or local memory servers. Only the BuffyMind server `personal-memory`.
- Do not run benchmarks or repeated smoke tests. Use read-only checks where possible.
- At the end, report what failed, what you checked, what you changed, what data was restored, and what still needs manual action. Do not print secrets or memory contents.
