# Configuration

## Cloudflare server

Reference file: `server/wrangler.jsonc.example`.

| Setting | Value | Notes |
|---|---|---|
| `name` | `buffymind` | Worker name |
| `main` | `src/index.ts` | entry point |
| `compatibility_date` | `2026-12-17` | Workers compatibility date |
| `compatibility_flags` | `["nodejs_compat"]` | Node module compatibility |
| `observability.enabled` | `false` | no logs or traces |
| `d1_databases[0].binding` | `DB` | used by code as `env.DB` |
| `d1_databases[0].database_name` | `buffymind-db` | D1 database name |
| `d1_databases[0].database_id` | `<real ID>` | copy from `wrangler d1 create`; do not commit if not needed |
| `d1_databases[0].migrations_dir` | `migrations` | migration folder |

## Cloudflare secret

| Secret | Use |
|---|---|
| `MCP_TOKEN` | Bearer token required on `/mcp` |

Set it with `npx wrangler secret put MCP_TOKEN` from `server/`. Do not save the value in repository files. For local development create `server/.dev.vars` with `MCP_TOKEN=<token>`; this file is in `.gitignore`.

If `MCP_TOKEN` is missing, the Worker rejects all requests to `/mcp` with `401`.

## Script environment variables

Used by `scripts/buffymind.mjs`:

| Variable | Value |
|---|---|
| `BUFFYMIND_MCP_URL` | Full endpoint URL, for example `https://<worker>/mcp` |
| `BUFFYMIND_MCP_TOKEN` | Bearer token, equal to the `MCP_TOKEN` secret |

The script never prints the token. Do not save these variables in committed files.

## Freebuff files

| File | Content |
|---|---|
| `freebuff/skills/personal-memory/SKILL.md` | Final account skill `personal-memory` (Italian, verified text) |
| `freebuff/account-instructions.md` | Final global Account Instructions (Italian, 4,428 characters) |
| `freebuff/mcp.example.json` | Example remote Custom MCP configuration with placeholders |

In the Account Instructions the existing instance host is `buffymind.<your-subdomain>.workers.dev`. For a new instance, replace the host with the new Worker host. The Account Instructions limit is 16,000 characters.

## Repository structure

```text
server/      TypeScript Worker, SQL migrations, dependencies, wrangler.jsonc.example
freebuff/    skill, Account Instructions, MCP config example
scripts/     export/import/search CLI
examples/    sample JSONL and sample configuration
prompts/     self-contained prompts for new AI sessions
docs/        architecture, guides, reference, troubleshooting, historical discovery
```

## Application configuration example

`examples/configuration.example.json` contains placeholder URLs, server name, scopes and Freebuff file paths. It contains no secrets.
