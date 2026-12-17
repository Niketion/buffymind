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

1. Check prerequisites: Node.js 20+ (24 recommended), npm, Git, Wrangler. Do not install system software without user consent.
2. Check whether the user is already authenticated with Wrangler (`npx wrangler whoami`). If not, guide the user through `npx wrangler login` or ask for a secure API token in the session environment (`CLOUDFLARE_API_TOKEN`). Never write the token to repository files.
3. From `server/`, run `npm ci` and `npm run typecheck`.
4. Create the D1 database: `npx wrangler d1 create buffymind-db` (or use an existing name chosen by the user). Copy `wrangler.jsonc.example` to `wrangler.jsonc` and set the real `database_id`. Do not commit `wrangler.jsonc` with real identifiers.
5. Apply migrations: `npx wrangler d1 migrations apply buffymind-db --remote`.
6. Set the secret `MCP_TOKEN`: ask the user to provide a secure token or generate one with a secure random generator, set it with `npx wrangler secret put MCP_TOKEN`, and tell the user to store it in a password manager. Never print, log or commit the token.
7. Deploy: `npm run deploy`. Record the public Worker URL on `workers.dev`.
8. Configure Freebuff:
   - add a remote Custom MCP named `personal-memory` with URL `https://<worker>/mcp` and header `Authorization: Bearer <MCP_TOKEN>`;
   - create/enable the account skill `personal-memory` from `freebuff/skills/personal-memory/SKILL.md`;
   - apply Account Instructions from `freebuff/account-instructions.md`, replacing the host `buffymind.<your-subdomain>.workers.dev` with the new Worker host. Preserve any existing account instructions and other skills/integrations; if instructions already contain BuffyMind text for another host, update only the BuffyMind block after backing up the current text.
9. Do not import real memory into the new instance unless the user asks; if they do, follow `prompts/IMPORT_EXISTING_MEMORY.md` and use `merge`.
10. Do not touch existing BuffyMind instances, other Workers, other D1 databases, other skills or other integrations in the account.
11. Do not run benchmarks, load tests or repeated smoke tests. At the end, report: Worker URL, D1 database name, applied migrations, deployed version, configured Freebuff items, and any remaining manual step. Do not print secrets.

Constraints:

- Free plan only: no paid services, no Durable Objects, no KV, no R2.
- Do not modify the server code or add features outside the repository scope unless the user explicitly asks.
- Never commit tokens, `wrangler.jsonc` with private IDs, `.dev.vars`, real memory files, backups or screenshots.
