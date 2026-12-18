# BuffyMind Documentation Index

## Architecture and reference

- [Architecture](architecture/overview.md) — components, request flow, member/admin authentication, MCP transport, scheduled handler.
- [Hybrid Memory Retrieval Engine](architecture/hybrid-search.md) — FTS5 keyword search, Workers AI + Vectorize semantic search, RRF hybrid ranking, automatic sync/queues, consistency model, embedding versioning, backup/DR, benchmark, quotas, security, staging validation.
- [Data model](architecture/data-model.md) — D1 tables, FTS5 virtual table, vector state and queues, `index_meta`, scopes, deduplication, updates, import/export.
- [MCP tools](reference/mcp-tools.md) — ordinary and administrative tools, input schemas and limits, output examples, including `search_memory`, `index_status`, `sync_index`.
- [JSONL format](reference/jsonl-format.md) — format compatible with `@modelcontextprotocol/server-memory`.
- [Configuration](reference/configuration.md) — variables, secrets (`MCP_TOKEN`, `MCP_ADMIN_TOKEN`), bindings, Cron Triggers, Node.js version, Freebuff files, scripts, staging variables.
- [Troubleshooting](troubleshooting/TROUBLESHOOTING.md) — quick diagnosis of common problems, including sync queues, cron and admin tools.
- [Brand assets](../assets/README.md) — mascot, banner, social preview and proposed repository metadata.

## Step-by-step guides

01. [Prerequisites](guides/01-prerequisites.md)
02. [Create a Cloudflare account](guides/02-cloudflare-account.md)
03. [Authenticate Wrangler](guides/03-wrangler-authentication.md)
04. [Create and configure the D1 database](guides/04-d1-database.md)
05. [Configure migrations](guides/05-migrations.md)
06. [Secure authentication](guides/06-authentication.md)
07. [Deploy the MCP server](guides/07-deploy-server.md)
08. [Register the Custom MCP in Freebuff](guides/08-freebuff-custom-mcp.md)
09. [Configure the personal-memory skill](guides/09-personal-memory-skill.md)
10. [Configure Account Instructions](guides/10-account-instructions.md)
11. [Daily memory use](guides/11-daily-use.md)
12. [Connect a second device](guides/12-second-device.md)
13. [Import existing MCP memory](guides/13-import-memory.md)
14. [Export and backup](guides/14-export-backup.md)
15. [Update the server](guides/15-update-server.md)
16. [Restore and disaster recovery](guides/16-disaster-recovery.md)
17. [Troubleshooting](guides/17-troubleshooting.md)
18. [Uninstall and removal](guides/18-uninstall.md)
19. [Hybrid search setup, migration, backfill, maintenance and staging checks](guides/19-hybrid-search.md)

## Ready-to-use prompts

Index: [prompts/INDEX.md](../prompts/INDEX.md)

| Task | Prompt | Guides |
|---|---|---|
| Connect a new computer to the existing instance | [SETUP_NEW_DEVICE.md](../prompts/SETUP_NEW_DEVICE.md) | 08, 09, 10, 12 |
| Deploy a new separate instance from scratch | [DEPLOY_NEW_INSTANCE.md](../prompts/DEPLOY_NEW_INSTANCE.md) | 01–10, 19 |
| Import a JSONL knowledge graph | [IMPORT_EXISTING_MEMORY.md](../prompts/IMPORT_EXISTING_MEMORY.md) | 13, 14, 19 |
| Recover after token, Worker, D1 or account config loss | [RECOVERY.md](../prompts/RECOVERY.md) | 16, 17 |

## Historical discovery and PoC (sanitized)

- [Discovery index](discovery/INDEX.md)

Reports in `docs/discovery/` describe discovery and PoC work from 17 December 2026. They are not current server documentation. They refer to the old local server `personal-memory-poc` and superseded setups. The source of truth is the code in `server/` and the current guides. The historical reports are kept in Italian to preserve the originals.
