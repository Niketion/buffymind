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
| `triggers.crons` | `["*/5 * * * *"]` | Cron Trigger for pending/retry/reconciliation recovery. Free: 5 triggers/account, minimum 1 minute, 10 ms CPU per run. Remove for keyword-only installs |
| `d1_databases[0].binding` | `DB` | used by code as `env.DB` |
| `d1_databases[0].database_name` | `buffymind-db` | D1 database name |
| `d1_databases[0].database_id` | `<real ID>` | copy from `wrangler d1 create`; do not commit if not needed |
| `d1_databases[0].migrations_dir` | `migrations` | migration folder (`0001`–`0006`) |
| `ai.binding` | `AI` | Workers AI binding; optional, enables embeddings |
| `vectorize[0].binding` | `VECTORIZE` | Vectorize binding; optional, enables semantic search |
| `vectorize[0].index_name` | `buffymind-memory` | Vectorize index name (dimensions `1024`, metric `cosine`) |

Remove the `ai` and `vectorize` blocks to run keyword-only search without Workers AI or Vectorize. Existing installations without these bindings keep working; hybrid `search_memory` falls back to keyword search.

Create the Vectorize index before deploying with bindings:

```bash
cd server
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

## Optional environment variables

Set these as Worker `vars` in `wrangler.jsonc` or in the Cloudflare dashboard. None of them is a secret.

| Variable | Default | Notes |
|---|---|---|
| `SEMANTIC_SEARCH_ENABLED` | enabled when `AI` and `VECTORIZE` exist | `false`, `0`, `off` or `no` disables semantic search, embeddings, vector sync and cron processing while keeping keyword search |
| `ADMIN_TOOLS_ENABLED` | unset | Set to `"true"` only for a single-token deployment: grants maintenance tools to `MCP_TOKEN` when `MCP_ADMIN_TOKEN` is not used. Recommended: leave unset and use a separate `MCP_ADMIN_TOKEN` |
| `EMBEDDING_MODEL` | `@cf/baai/bge-m3` | Workers AI embedding model ID; changing it requires reindexing (automatic detection/reconciliation or `sync_index --rebuild`) |
| `EMBEDDING_DIMENSIONS` | `1024` | Must match the Vectorize index dimensions (1–4096) |
| `SEMANTIC_MIN_SCORE` | `0.50` | Minimum cosine similarity for semantic results (`0..1`). Calibrated on the real BGE-M3 staging benchmark with 30 negative calibration queries; validate again on your own data |
| `EMBEDDING_TIMEOUT_MS` | `8000` | Workers AI call timeout (`500..60000`) |
| `VECTORIZE_TIMEOUT_MS` | `5000` | Vectorize call timeout (`500..60000`) |
| `EMBEDDING_BATCH_SIZE` | `16` | Texts per Workers AI request (`1..100`) |
| `SYNC_BATCH_SIZE` | `10` | Upsert rows per background `waitUntil` sync batch after a write tool (`1..50`) |
| `CRON_BATCH_SIZE` | `10` | Upsert rows processed per Cron Trigger invocation (`1..50`); deletes batch is up to 100 |
| `SYNC_MAX_ATTEMPTS` | `8` | Attempts before a queue row is marked exhausted (kept in D1, shown in status, retry with `sync_index { retryExhausted: true }`) |
| `VECTORIZE_VISIBILITY_WINDOW_MS` | `180000` | Window used by `index_status.pendingVisibility` to count recently accepted vectors (`0..3600000`). Covers the observed Vectorize visibility lag (180 s) |
| `REBUILD_COOLDOWN_MS` | `600000` | Minimum interval between `rebuild: true` requests per scope (`0` disables; max 24 h) |

Invalid numeric values fall back to defaults or are clamped to the documented range.

## Cloudflare secrets

| Secret | Use |
|---|---|
| `MCP_TOKEN` | Bearer token required on `/mcp` for ordinary memory tools |
| `MCP_ADMIN_TOKEN` | Optional dedicated Bearer token for administrative tools (`index_status`, `sync_index`) and the CLI |
| `ADMIN_TOOLS_ENABLED` (var, not secret) | Explicit single-token opt-in alternative to `MCP_ADMIN_TOKEN` |

Set secrets with `npx wrangler secret put MCP_TOKEN` and `npx wrangler secret put MCP_ADMIN_TOKEN` from `server/`. Do not save values in repository files. For local development create `server/.dev.vars` with `MCP_TOKEN=...` (and optionally `MCP_ADMIN_TOKEN=...`); this file is in `.gitignore`.

If `MCP_TOKEN` is missing, the Worker rejects all requests to `/mcp` with `401`. Admin tools are registered only when the request token role is admin; with `MCP_ADMIN_TOKEN` configured, the member token never sees them.

### Cron Trigger notes

- `scheduled()` runs bounded reconciliation and one sync batch; claim leases prevent duplicate work if invocations overlap.
- Free plan limits (December 2026): 5 Cron Triggers per account, minimum interval 1 minute, UTC, 10 ms CPU and 50 subrequests per invocation, 15 min wall time. Changes can take up to 15 minutes to propagate.
- Monitor daily Worker requests in the Cloudflare dashboard: Cloudflare pricing examples count each cron invocation as a request. A run with no pending work only performs a few small indexed D1 reads.

## Script environment variables

Used by `scripts/buffymind.mjs`:

| Variable | Value |
|---|---|
| `BUFFYMIND_MCP_URL` | Full endpoint URL, for example `https://<worker>/mcp` |
| `BUFFYMIND_MCP_TOKEN` | Bearer token, equal to the `MCP_TOKEN` secret (ordinary tools) |
| `BUFFYMIND_MCP_ADMIN_TOKEN` | Bearer token, equal to the `MCP_ADMIN_TOKEN` secret (required for `index-status` and `sync-index`) |

The script never prints tokens. Do not save variables in committed files. `export-all <dir>` exports the three scopes into `backup-personal.jsonl`, `backup-professional.jsonl`, `backup-project.jsonl`.

### Staging benchmark / remote tests (opt-in)

| Variable | Value |
|---|---|
| `BUFFYMIND_RUN_REMOTE_TESTS` | `1` to enable `server/tests/remote/staging.test.ts` |
| `BUFFYMIND_STAGING_URL` | Staging `/mcp` URL (must not be production) |
| `BUFFYMIND_STAGING_TOKEN` | Staging member token |
| `BUFFYMIND_STAGING_ADMIN_TOKEN` | Staging admin token (status/admin checks, benchmark setup/cleanup) |
| `BUFFYMIND_RUN_STAGING_BENCHMARK` | `1` to run `scripts/benchmark-staging.mjs` |
| `BUFFYMIND_STAGING_TEST_HYBRID` | `1` to assert real hybrid mode works (no fallback) |
| `BUFFYMIND_ALLOW_NON_STAGING_HOST` | `1` to allow a staging URL without staging/stage/test/dev in the hostname (production host is always refused) |

## Node.js and tooling

`server/package.json` declares `engines.node >= 22.19.0`. Node.js 24 LTS is recommended. `node:sqlite` is used by the test harness; `npm run test:workers` uses the Wrangler bundle and Miniflare/workerd from the pinned dependencies.

## Freebuff files

| File | Content |
|---|---|
| `freebuff/skills/personal-memory/SKILL.md` | Final account skill `personal-memory` (Italian, hybrid search, ordinary tools only, no maintenance tools) |
| `freebuff/account-instructions.md` | Final global Account Instructions (Italian, condensed policy) |
| `freebuff/mcp.example.json` | Example remote Custom MCP configuration with placeholders |

In the Account Instructions the existing instance host is `buffymind.<your-subdomain>.workers.dev`. For a new instance, replace the host with the new Worker host. The Account Instructions limit is 16,000 characters; repository updates do not change the active Freebuff account.

## Embedding and privacy configuration

Embeddings are generated by Cloudflare Workers AI (`@cf/baai/bge-m3` by default) and stored in Cloudflare Vectorize. Cloudflare's model page lists zero data retention for BGE-M3. Observation text is not stored in Vectorize metadata; D1 keeps the authoritative memories. The Worker does not log memory content or search queries (`observability` is disabled). Maintenance tools return counts/timestamps only. No external observability service is used.

## Repository structure

```text
server/      TypeScript Worker, SQL migrations, tests, wrangler.jsonc.example
freebuff/    skill, Account Instructions, MCP config example
scripts/     export/import/search/index CLI and opt-in staging benchmark
examples/    sample JSONL and sample configuration
prompts/     self-contained prompts for new AI sessions
docs/        architecture, guides, reference, troubleshooting, historical discovery
```

## Application configuration example

`examples/configuration.example.json` contains placeholder URLs, server name, scopes and Freebuff file paths. It contains no secrets.
