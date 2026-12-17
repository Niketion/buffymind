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
2. **Worker missing or misconfigured**: recreate `server/wrangler.jsonc` from `wrangler.jsonc.example` with the existing database name and ID. Run `npm ci`, `npm run typecheck` and `npm run deploy` from `server/`. Set `MCP_TOKEN` after deployment if the secret is missing.
3. **D1 database lost**: create a replacement database, set its name and ID in the Worker configuration and apply migrations with `npx wrangler d1 migrations apply <database-name> --remote`. Deploy the Worker, verify its secret and connector, then merge the latest per-scope backups following guide 13.
4. **Freebuff configuration lost**: restore the remote Custom MCP `personal-memory`, enable the bundled skill and restore the BuffyMind Account Instructions block. Guide 10 describes the experimental PUT integration. Preserve other instructions, skills and integrations.
5. **Skill or instructions not loaded**: check skill `enabled` state, description, instructions, and Account Instructions presence. Fix only missing items.

Rules:

- Back up current data (export all scopes) before any import or destructive operation, when the server is reachable.
- Never use `replace` unless restoring an export into the same scope and the user confirms; prefer `merge`.
- Never write tokens, secrets, real memory files or backups into the repository.
- Never delete other Workers, D1 databases, skills, integrations or account instructions.
- Do not use `personal-memory-poc` or local memory servers. Only the BuffyMind server `personal-memory`.
- Do not run benchmarks or repeated smoke tests. Use read-only checks where possible.
- At the end, report what failed, what you checked, what you changed, what data was restored, and what still needs manual action. Do not print secrets or memory contents.
