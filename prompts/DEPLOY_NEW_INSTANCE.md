# Prompt — Deploy a new BuffyMind instance from scratch

Copy this prompt into a new Freebuff session to create a **new, independent** BuffyMind instance (new Cloudflare Worker, new D1 database and optional Vectorize index). Use it only when you want a separate instance, not when connecting a device to an existing one.

---

You are deploying a new BuffyMind instance from the repository `https://github.com/Niketion/buffymind` on Cloudflare's free plan. Use the repository documentation as the source of truth and do not redo discovery or PoC work.

First read:

- `README.md`
- `docs/guides/01-prerequisites.md` through `docs/guides/10-account-instructions.md`
- `docs/guides/19-hybrid-search.md`
- `docs/architecture/overview.md`
- `docs/architecture/data-model.md`
- `docs/architecture/hybrid-search.md`
- `docs/reference/configuration.md`
- `docs/reference/mcp-tools.md`
- `docs/troubleshooting/TROUBLESHOOTING.md`

Then perform these steps, asking the user only for missing information:

1. Check prerequisites: Node.js 22.19+ (24 LTS recommended), npm and Git. Run `npm ci` from `server/` to install project dependencies, including the pinned version of Wrangler. Do not install system software without user consent.
2. Check whether the user is already authenticated with Wrangler (`npx wrangler whoami`). If not, guide the user through `npx wrangler login` or ask for a secure API token in the session environment (`CLOUDFLARE_API_TOKEN`). Never write the token to repository files.
3. From `server/`, run `npm run typecheck`, `npm test` and `npm run test:workers`.
4. Confirm the target Cloudflare account and choose unused Worker, D1 and Vectorize names. Create the new D1 database with `npx wrangler d1 create <database-name>`. Copy `wrangler.jsonc.example` to `wrangler.jsonc` and set the Worker name, D1 database name and new `database_id`. For semantic search (default in the example), also create the Vectorize index with `npx wrangler vectorize create <index-name> --dimensions=1024 --metric=cosine` and keep the `AI` and `VECTORIZE` bindings. If the user wants keyword-only, remove those bindings and skip Vectorize. Keep `wrangler.jsonc` out of Git.
5. Apply migrations to the new database with `npx wrangler d1 migrations apply <database-name> --remote` (files `0001_init.sql`, `0002_hybrid_search.sql` and `0003_hardening.sql`).
6. Deploy with `npm run deploy` and record the `workers.dev` URL.
7. Set `MCP_TOKEN` on the new Worker with `npx wrangler secret put MCP_TOKEN` (ordinary memory tools, used by Freebuff) and a separate `MCP_ADMIN_TOKEN` with `npx wrangler secret put MCP_ADMIN_TOKEN` (administrative CLI tools only). Use random tokens of at least 32 bytes and enter them through the local secret prompt. Store them privately in a password manager.
8. Configure Freebuff:
   - add a remote Custom MCP named `personal-memory` with URL `https://<worker>/mcp` and header `Authorization: Bearer <MCP_TOKEN>`;
   - create/enable the account skill `personal-memory` from `freebuff/skills/personal-memory/SKILL.md`;
   - apply Account Instructions from `freebuff/account-instructions.md` with the new Worker host. Preserve unrelated instructions, skills and integrations. The PUT method in guide 10 is experimental. If the account already uses another BuffyMind host, confirm the account change before replacing its connector or policy. Back up the current instructions first.
9. Do not import real memory into the new instance unless the user asks; if they do, follow `prompts/IMPORT_EXISTING_MEMORY.md` and use `merge`. Indexing is automatic (`waitUntil` after writes and the Cron Trigger every 5 minutes). After a large import, an administrator may optionally run `BUFFYMIND_MCP_ADMIN_TOKEN=... node scripts/buffymind.mjs sync-index --limit 20` in batches until pending vector work is zero (guide 19). Never print either token.
10. Do not touch existing BuffyMind instances, other Workers, other D1 databases, other Vectorize indexes, other skills or other integrations in the account.
11. Do not run benchmarks, load tests or repeated smoke tests. At the end, report: Worker URL, D1 database name, applied migrations, deployed version, whether semantic search is enabled, configured Freebuff items, and any remaining manual step. Do not print secrets.

Constraints:

- Free plan only: no paid services, no Durable Objects, no KV, no R2.
- Do not modify the server code or add features outside the repository scope unless the user explicitly asks.
- Never commit tokens, `wrangler.jsonc` with private IDs, `.dev.vars`, real memory files, backups or screenshots.
