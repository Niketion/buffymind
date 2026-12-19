# BuffyMind Documentation

BuffyMind documentation is organized into four areas: Getting Started, User Guides, Technical Documentation, and Project & Release Docs.

## Getting Started

- [Getting Started](GETTING_STARTED.md): Complete beginner installation guide from zero prerequisites to verified memory recall.
- [Ready-to-Use Prompts](../prompts/INDEX.md): Copy-paste prompts for deploying a new instance, connecting another device, importing memory, or recovering a broken setup.

## User Guides

- [Daily Use](guides/daily-use.md): How BuffyMind behaves in chat, memory scopes, CLI commands, and editing or deleting facts.
- [Bootstrap and Lifecycle](guides/bootstrap-and-lifecycle.md): Authoritative guide for the Cursor bootstrap rule, dynamic policy (`get_memory_policy`), optional `personal-memory` skill, policy updates, deactivation, reactivation, and legacy migration.
- [Connect a Second Device](guides/second-device.md): Connect another computer to an existing BuffyMind instance without creating duplicate Cloudflare resources.
- [Import and Export](guides/import-and-export.md): Back up scopes to JSONL and import existing `@modelcontextprotocol/server-memory` graphs.
- [Update and Rollback](guides/update-and-rollback.md): Upgrade Worker code, apply D1 migrations, and roll back safely.
- [Hybrid Search Operations](guides/hybrid-search-operations.md): Enable hybrid search, monitor `index-status`, tune parameters, rebuild indexes, and run opt-in staging validation.
- [Disaster Recovery](guides/disaster-recovery.md): Recover from lost tokens, Worker config, D1 database, Vectorize index, or Freebuff settings.
- [Deactivate, Uninstall, and Reactivate](guides/uninstall.md): Stop memory use temporarily, uninstall locally while keeping data, reactivate, or permanently delete Cloudflare resources.
- [Troubleshooting](troubleshooting/TROUBLESHOOTING.md): Symptom table and diagnostic commands for HTTP, D1, Vectorize, sync queues, policy, and Freebuff issues.

## Technical Documentation

- [Architecture Overview](architecture/overview.md): Worker components, dynamic policy flow, `/mcp` and `/identity` routing, auth roles, and Cron Trigger.
- [Data Model](architecture/data-model.md): D1 tables, migrations `0001` through `0006`, FTS5 virtual table, vector queues, tombstones, and triggers.
- [Hybrid Search Architecture](architecture/hybrid-search.md): FTS5/BM25 keyword search, BGE-M3 + Vectorize semantic search, multi-token keyword gating, RRF fusion, tombstones, and benchmark calibration.
- [Design Decisions](architecture/design-decisions.md): Public summary of key architectural, policy, evaluation, and security decisions.
- [MCP Tools Reference](reference/mcp-tools.md): Input schemas, validation limits, response shapes, and error codes for all 13 ordinary tools and 2 admin tools.
- [Configuration Reference](reference/configuration.md): Wrangler bindings, Worker `vars`, Cloudflare secrets, CLI environment variables, and staging options.
- [JSONL Format Reference](reference/jsonl-format.md): `@modelcontextprotocol/server-memory` record schema and import/export rules.

## Project and Release Docs

- [Changelog](../CHANGELOG.md)
- [Security Policy](../SECURITY.md)
- [Contributing](../CONTRIBUTING.md)
- [Release Validation Report (v1.2.0)](releases/v1.2.0-validation.md)
- [Brand Assets](../assets/README.md)
