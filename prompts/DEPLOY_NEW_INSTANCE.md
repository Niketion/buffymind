# Prompt — Deploy a new BuffyMind instance from scratch

Copy this prompt into a new Freebuff session to create a **new, independent** BuffyMind instance (new Cloudflare Worker and new D1 database). Use it only when you want a separate instance, not when connecting a device to an existing one.

---

You are deploying a new BuffyMind instance from the repository `https://github.com/Niketion/buffymind` on Cloudflare's free plan. Use the repository documentation as the source of truth and do not redo discovery or PoC work.

First read:

- `README.md`
- `docs/guides/01-prerequisites.md` through `docs/guides/10-account-instructions.md`
- `docs/architecture/overview.md`
- `docs/architecture/data-model.md`
- `docs/reference/configuration.md`
- `docs/reference/mcp-tools.md`
- `docs/troubleshooting/TROUBLESHOOTING.md`

Then perform these steps, asking the user only for missing information:

1. Check prerequisites: Node.js 22.19+ (24 LTS recommended), npm and Git. Run `npm ci` from `server/` to install project dependencies, including the pinned version of Wrangler. Do not install system software without user consent.
2. Check whether the user is already authenticated with Wrangler (`npx wrangler whoami`). If not, guide the user through `npx wrangler login` or ask for a secure API token in the session environment (`CLOUDFLARE_API_TOKEN`). Never write the token to repository files.
3. From `server/`, run `npm run typecheck`.
4. Confirm the target Cloudflare account and choose unused Worker and D1 names. Create the new database with `npx wrangler d1 create <database-name>`. Copy `wrangler.jsonc.example` to `wrangler.jsonc` and set the Worker name, D1 database name and new `database_id`. Keep this local file out of Git.
5. Apply migrations to the new database with `npx wrangler d1 migrations apply <database-name> --remote`.
6. Deploy with `npm run deploy` and record the `workers.dev` URL.
7. Set `MCP_TOKEN` on the new Worker with `npx wrangler secret put MCP_TOKEN`. Use a random token of at least 32 bytes and enter it through the local secret prompt. Store it privately in a password manager.
8. Configure Freebuff:
   - add a remote Custom MCP named `personal-memory` with URL `https://<worker>/mcp` and header `Authorization: Bearer <MCP_TOKEN>`;
   - create/enable the account skill `personal-memory` from `freebuff/skills/personal-memory/SKILL.md`;
   - apply Account Instructions from `freebuff/account-instructions.md` with the new Worker host. Preserve unrelated instructions, skills and integrations. The PUT method in guide 10 is experimental. If the account already uses another BuffyMind host, confirm the account change before replacing its connector or policy. Back up the current instructions first.
9. Do not import real memory into the new instance unless the user asks; if they do, follow `prompts/IMPORT_EXISTING_MEMORY.md` and use `merge`.
10. Do not touch existing BuffyMind instances, other Workers, other D1 databases, other skills or other integrations in the account.
11. Do not run benchmarks, load tests or repeated smoke tests. At the end, report: Worker URL, D1 database name, applied migrations, deployed version, configured Freebuff items, and any remaining manual step. Do not print secrets.

Constraints:

- Free plan only: no paid services, no Durable Objects, no KV, no R2.
- Do not modify the server code or add features outside the repository scope unless the user explicitly asks.
- Never commit tokens, `wrangler.jsonc` with private IDs, `.dev.vars`, real memory files, backups or screenshots.
