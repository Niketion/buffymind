# Configuration Reference

## Cloudflare Worker (`server/wrangler.jsonc.example`)

Copy `server/wrangler.jsonc.example` to `server/wrangler.jsonc` (untracked in Git) and set `d1_databases[0].database_id`.

| Setting | Default | Notes |
| --- | --- | --- |
| `name` | `buffymind` | Worker name |
| `main` | `src/index.ts` | Worker entry point |
| `compatibility_date` | `2026-12-17` | Workers runtime compatibility date |
| `compatibility_flags` | `["nodejs_compat"]` | Node compatibility flag |
| `observability.enabled` | `false` | Disables Worker logs and traces |
| `triggers.crons` | `["*/5 * * * *"]` | Cron Trigger for queue draining and reconciliation. Remove for keyword-only installs. |
| `d1_databases[0].binding` | `DB` | Exposed as `env.DB` |
| `d1_databases[0].database_name` | `buffymind-db` | D1 database name |
| `d1_databases[0].database_id` | `<real ID>` | Output of `npx wrangler d1 create` |
| `d1_databases[0].migrations_dir` | `migrations` | Migrations `0001` through `0006` |
| `ai.binding` | `AI` | Optional Workers AI binding for embeddings |
| `vectorize[0].binding` | `VECTORIZE` | Optional Vectorize binding for semantic search |
| `vectorize[0].index_name` | `buffymind-memory` | Vectorize index (`--dimensions=1024 --metric=cosine`) |

Create the Vectorize index before deploying with semantic bindings:

```bash
cd server
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

Remove the `ai`, `vectorize`, and `triggers` blocks to run keyword-only search on D1 FTS5.

## Worker Variables (`vars`)

Defined in `server/src/config.ts`. Out-of-range numeric values are clamped; invalid strings fall back to defaults.

| Variable | Default | Range / Values | Notes |
| --- | --- | --- | --- |
| `SEMANTIC_SEARCH_ENABLED` | enabled when `AI` + `VECTORIZE` exist | `"false"`, `"0"`, `"off"`, `"no"` disable | Disables semantic search, embeddings, vector sync, and cron work while keeping FTS5 keyword search |
| `SEMANTIC_MIN_SCORE` | `0.50` | `0..1` | Minimum cosine similarity for semantic hits. Calibrate on the calibration split and verify in isolated staging; see [Hybrid search architecture](../architecture/hybrid-search.md#benchmark-calibration-corrected-in-120) |
| `EMBEDDING_MODEL` | `@cf/baai/bge-m3` | string | Workers AI embedding model ID; changing requires reindexing |
| `EMBEDDING_DIMENSIONS` | `1024` | `1..4096` | Must match Vectorize index dimensions |
| `EMBEDDING_TIMEOUT_MS` | `8000` | `500..60000` | Workers AI request timeout (ms) |
| `VECTORIZE_TIMEOUT_MS` | `5000` | `500..60000` | Vectorize query/upsert/delete timeout (ms) |
| `EMBEDDING_BATCH_SIZE` | `16` | `1..100` | Texts per Workers AI embedding call |
| `SYNC_BATCH_SIZE` | `10` | `1..50` | Upsert rows per `ctx.waitUntil()` batch after a write |
| `CRON_BATCH_SIZE` | `10` | `1..50` | Upsert rows per Cron Trigger run (deletes batch up to 100) |
| `SYNC_MAX_ATTEMPTS` | `8` | `1..50` | Retries before marking a queue row exhausted (`exhausted_at`) |
| `VECTORIZE_VISIBILITY_WINDOW_MS` | `180000` | `0..3600000` | Window (ms) used by `index_status.pendingVisibility` and tombstone age floor (covers observed 90 to 180 s Vectorize lag) |
| `REBUILD_COOLDOWN_MS` | `600000` | `0..86400000` | Minimum interval (ms) between `sync_index { rebuild: true }` calls (default 10 min; `0` disables) |
| `MEMORY_POLICY_ENABLED` | enabled (`true`) | `"false"`, `"0"`, `"off"`, `"no"` disable | Behavioral opt-out: makes `get_memory_policy` return `enabled: false` without editing or reimporting the bootstrap. Compliant clients skip BuffyMind memory operations while D1 data stays intact. **Not a server-side authorization boundary**: memory tools remain callable with a valid `MCP_TOKEN`. For access control, disable/remove the connector, rotate tokens, or remove/restrict the Worker. |
| `ADMIN_TOOLS_ENABLED` | unset (`false`) | `"true"` | Explicit opt-in for single-token setups: grants admin role to `MCP_TOKEN`. Prefer a separate `MCP_ADMIN_TOKEN`. |
| `ENVIRONMENT` | `"production"` | string | Returned by admin-only `GET /identity` |
| `STAGING_ID` | `null` | string | Optional staging deployment identifier returned by `GET /identity` |

## Cloudflare Secrets

Set secrets from `server/` using `npx wrangler secret put <NAME>`. For local dev, place them in `server/.dev.vars` (gitignored).

| Secret | Role |
| --- | --- |
| `MCP_TOKEN` | Required Bearer token for `/mcp` (13 ordinary tools: 12 memory tools + `get_memory_policy`). If unset, all `/mcp` requests return `401`. |
| `MCP_ADMIN_TOKEN` | Optional dedicated Bearer token for admin tools (`index_status`, `sync_index`) and `GET /identity`. |

## CLI Environment Variables (`scripts/buffymind.mjs`)

| Variable | Purpose |
| --- | --- |
| `BUFFYMIND_MCP_URL` | Full `/mcp` endpoint URL, for example `https://buffymind.<subdomain>.workers.dev/mcp` |
| `BUFFYMIND_MCP_TOKEN` | Regular member Bearer token (`MCP_TOKEN`) |
| `BUFFYMIND_MCP_ADMIN_TOKEN` | Admin Bearer token (`MCP_ADMIN_TOKEN`), required for `index-status` and `sync-index` |

## Staging Test and Benchmark Variables (Opt-In)

Used by `server/tests/remote/staging.test.ts` and `scripts/benchmark-staging.mjs`:

| Variable | Purpose |
| --- | --- |
| `BUFFYMIND_RUN_REMOTE_TESTS` | Set to `1` to run `server/tests/remote/staging.test.ts` |
| `BUFFYMIND_RUN_STAGING_BENCHMARK` | Set to `1` to run `scripts/benchmark-staging.mjs` |
| `BUFFYMIND_STAGING_URL` | Dedicated staging `/mcp` URL (production and non-staging-like hosts are refused unless explicitly allowed) |
| `BUFFYMIND_STAGING_TOKEN` | Staging member token |
| `BUFFYMIND_STAGING_ADMIN_TOKEN` | Staging admin token (used for `/identity`, `index_status`, `sync_index`) |
| `BUFFYMIND_STAGING_ID` | Expected staging identity value returned by `GET /identity` |
| `BUFFYMIND_STAGING_HOST` | Optional exact expected staging hostname |
| `BUFFYMIND_PRODUCTION_HOST` | Optional production hostname that both staging scripts refuse explicitly |
| `BUFFYMIND_STAGING_TEST_HYBRID` | Set to `1` to assert hybrid mode succeeds without fallback |
| `BUFFYMIND_ALLOW_NON_STAGING_HOST` | Set to `1` to allow staging hostnames without `staging`/`stage`/`test`/`dev` |
| `BUFFYMIND_BENCHMARK_TIMEOUT_MS` | Overall staging benchmark timeout (default `900000`) |
| `BUFFYMIND_BENCHMARK_QUERY_LIMIT` | Limit queries per split for bounded smoke runs |
| `BUFFYMIND_BENCHMARK_OBSERVATION_LIMIT` | Limit loaded observations for bounded smoke runs |

## Runtime and Repository Files

- **Node.js**: `>= 22.19.0` (24 LTS recommended). Local tests use built-in `node:sqlite`; `npm run test:workers` uses the pinned Wrangler and Miniflare/workerd packages.
- **Freebuff assets**:
  - `freebuff/buffymind.mdc`: stable, minimal Cursor bootstrap rule (`alwaysApply: true`) copied to `~/.cursor/rules/buffymind.mdc` and imported once through Freebuff **Settings → Import setup → Scan again → Cursor → buffymind.mdc (Instructions)**. It checks that `personal-memory` is available and enabled, retrieves `get_memory_policy` once (reusing a result already obtained by the optional skill), and follows the response only when it has the expected `policyId`, supported `contract`, non-empty `policy`/`version`, and `enabled: true`. Malformed, incomplete, incompatible, or disabled responses make the agent skip BuffyMind memory operations for that conversation, continue normally, not retry, and not automatically substitute another memory server; unrelated MCP integrations and explicit requests remain allowed.
  - `scripts/setup-bootstrap.mjs`: cross-platform setup helper (`status`, `apply`, `remove`; `--home <dir>`, `--json`). Creates or removes only a regular BuffyMind-managed `~/.cursor/rules/buffymind.mdc`, never overwrites unrelated rules or follows/deletes symlink or junction targets, reports unreadable paths and conflicts safely, and never calls Freebuff APIs.
  - `freebuff/skills/personal-memory/SKILL.md`: optional account skill pointer with the same validation and opt-out rules (retrieves `get_memory_policy` once, reuses an existing policy result, and is not required when the bootstrap rule is imported). Disabling this optional skill alone does not deactivate an imported bootstrap. Update an existing legacy skill through the official Freebuff Skill editor; fresh installations do not need legacy migration.
  - `freebuff/mcp.example.json`: Custom MCP placeholder config.
- **Dynamic policy**: `server/src/memory-policy.ts` is the single versioned policy source returned by `get_memory_policy` (`policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, current policy version `1.2.0`). Product version (`1.2.0`), policy version (`1.2.0`), and contract version (`v1`) are independent identifiers. The response includes `enabled` (default `true`). Policy updates and `MEMORY_POLICY_ENABLED` toggles deploy with the Worker and do not require reimporting the Cursor rule. Imported older bootstrap instructions remain compatible but lack the newest response-validation and duplicate-call safeguards. `MEMORY_POLICY_ENABLED` is a behavioral opt-out, not a server-side authorization boundary. Functional uninstall uses `node scripts/setup-bootstrap.mjs remove` and preserves Cloudflare resources by default ([Guide 18](../guides/18-uninstall.md)).
- **Example config**: `examples/configuration.example.json` (placeholders only, no secrets).
