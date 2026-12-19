# BuffyMind Documentation Index

## Architecture and Reference

- [Architecture overview](architecture/overview.md): Worker components, dynamic policy bootstrap flow, `/mcp` and `/identity` routing, authentication, stateless MCP transport, Cron Trigger.
- [Design decisions](architecture/design-decisions.md): sanitized high-level decisions on product boundary, dynamic policy, behavioral opt-out, benchmark methodology, and release/security boundaries.
- [Hybrid search architecture](architecture/hybrid-search.md): FTS5/BM25 keyword search, Workers AI BGE-M3 + Vectorize semantic search, multi-token keyword gating, RRF fusion, tombstones, calibration methodology, and evidence types.
- [Data model](architecture/data-model.md): D1 tables, migrations `0001` through `0006`, FTS5 virtual table, vector queues and tombstones, `index_meta`, triggers, scopes, deduplication.
- [MCP tools reference](reference/mcp-tools.md): 13 ordinary tools (12 memory tools + `get_memory_policy`) + 2 admin tools (`index_status`, `sync_index`), input schemas, limits, and error codes.
- [Configuration reference](reference/configuration.md): Wrangler bindings, Worker `vars`, Cloudflare secrets, CLI and staging env vars, Node.js requirements.
- [JSONL format reference](reference/jsonl-format.md): `@modelcontextprotocol/server-memory` import/export format and rules.
- [Troubleshooting](troubleshooting/TROUBLESHOOTING.md): single troubleshooting reference for HTTP, D1, Vectorize, sync queues, tombstones, cron, policy, and Freebuff issues.
- [Brand assets](../assets/README.md): mascot, banner, social preview, and repository metadata.

## Step-by-Step Guides

01. [Prerequisites](guides/01-prerequisites.md)
02. [Create a Cloudflare account](guides/02-cloudflare-account.md)
03. [Authenticate Wrangler](guides/03-wrangler-authentication.md)
04. [Create and configure the D1 database](guides/04-d1-database.md)
05. [Apply D1 migrations](guides/05-migrations.md)
06. [Configure authentication secrets](guides/06-authentication.md)
07. [Deploy the MCP server](guides/07-deploy-server.md)
08. [Register the Custom MCP in Freebuff](guides/08-freebuff-custom-mcp.md)
09. [Optional `personal-memory` account skill](guides/09-personal-memory-skill.md)
10. [Configure, deactivate, uninstall, and reactivate the bootstrap rule](guides/10-bootstrap-instructions.md)
11. [Daily memory use](guides/11-daily-use.md)
12. [Connect a second device](guides/12-second-device.md)
13. [Import existing MCP memory](guides/13-import-memory.md)
14. [Export and backup](guides/14-export-backup.md)
15. [Update the server](guides/15-update-server.md)
16. [Restore and disaster recovery](guides/16-disaster-recovery.md)
17. [Troubleshooting](troubleshooting/TROUBLESHOOTING.md) (consolidated into the single troubleshooting reference)
18. [Deactivate, uninstall, and reactivate](guides/18-uninstall.md)
19. [Hybrid search operations and tuning](guides/19-hybrid-search.md)

## Operational Prompts

Index: [prompts/INDEX.md](../prompts/INDEX.md)

| Task | Prompt | Related Guides |
| --- | --- | --- |
| Connect another machine to an existing instance | [SETUP_NEW_DEVICE.md](../prompts/SETUP_NEW_DEVICE.md) | 08, 09, 10, 12 |
| Deploy a new separate instance from scratch (fresh installation) | [DEPLOY_NEW_INSTANCE.md](../prompts/DEPLOY_NEW_INSTANCE.md) | 01 to 10, 19 |
| Import a JSONL knowledge graph | [IMPORT_EXISTING_MEMORY.md](../prompts/IMPORT_EXISTING_MEMORY.md) | 13, 14, 19 |
| Recover after token, Worker, D1, Vectorize, or config loss | [RECOVERY.md](../prompts/RECOVERY.md) | 16, Troubleshooting |

## Release and Project Docs

- [Changelog](../CHANGELOG.md)
- [Security policy](../SECURITY.md)
- [Contributing](../CONTRIBUTING.md)
- [Release validation report (1.2.0)](releases/v1.2.0-validation.md)
- [Demo storyboard (60–90 seconds)](demo-storyboard.md)
