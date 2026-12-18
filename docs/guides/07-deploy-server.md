# 07 — Deploy the MCP server

## Goal

Publish the BuffyMind Worker on Cloudflare and get the HTTPS URL of the `/mcp` endpoint. This guide is only for a **new infrastructure** (or to update an existing instance).

## Prerequisites

- Guides 03, 04, 05 and 06 completed.
- `server/wrangler.jsonc` with the real `database_id`.
- Dependencies installed in `server/`.
- Optional for semantic search: Cloudflare Workers AI and Vectorize available on the free plan (no paid plan required). Keyword search works without them.

## Steps

1. Open `server/` and check the TypeScript build (`npm ci && npm run typecheck && npm test && npm run test:workers`).
2. Optional but included in `wrangler.jsonc.example`: create the Vectorize index with 1024 dimensions and cosine metric.
3. Check that `wrangler.jsonc` includes the `DB` binding and, for semantic search, the `AI`, `VECTORIZE` and `triggers.crons` settings (default every 5 minutes).
4. Apply remote migrations `0001`–`0003` (guide 05) so FTS5, vector sync and hardening metadata exist.
5. Deploy with Wrangler.
6. Note the URL shown (`https://buffymind.<subdomain>.workers.dev`).
7. Check that `MCP_TOKEN` exists (guide 06) and set the separate `MCP_ADMIN_TOKEN` for maintenance/CLI.
8. If the instance already contains memories, backfill happens automatically via `waitUntil` + Cron Trigger; for large datasets accelerate with the admin CLI `sync-index` in batches (guide 19) and verify `index_status`.
9. Do not send test requests with real data before configuring Freebuff (guide 08).

## Commands

```bash
cd server
npm ci
npm run typecheck
npm test
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
npx wrangler secret list
```

`npm run deploy` runs `wrangler deploy`. The public endpoint URL is:

```text
https://<worker-name>.<subdomain>.workers.dev/mcp
```

To run **keyword-only** without Workers AI or Vectorize, remove the `ai` and `vectorize` blocks from `wrangler.jsonc` before deploying. Hybrid `search_memory` then falls back to keyword results automatically. You can also keep the bindings and set `SEMANTIC_SEARCH_ENABLED: "false"` in `vars`.

## Expected result

- `tsc --noEmit` ends with no errors and `npm test` passes.
- The Vectorize index exists (if semantic search is enabled).
- Wrangler shows `Deployed buffymind triggers` and the `*.workers.dev` URL.
- `wrangler secret list` contains `MCP_TOKEN`.
- Remote migrations `0001_init.sql`, `0002_hybrid_search.sql` and `0003_hardening.sql` are applied.
- `MCP_TOKEN` and `MCP_ADMIN_TOKEN` exist; ordinary tokens do not expose `index_status`/`sync_index`.
- Cron Trigger `*/5 * * * *` (or your interval) appears in the Cloudflare dashboard; trigger propagation can take up to 15 minutes.

## Common errors

- `Missing entry-point`: run the command from `server/`.
- `no such table: observations_fts`: remote migration `0002_hybrid_search.sql` not applied.
- Vectorize index name mismatch or wrong dimensions: create the index with `--dimensions=1024 --metric=cosine` and use the same `index_name` as in the binding.
- `no such binding AI`/`VECTORIZE` after removing blocks: semantic search is disabled; hybrid falls back to keyword.
- Host rejected by the handler with a custom domain: use the `workers.dev` URL or add `allowedHostnames` to `createMcpHandler`.
- `401` after deploy: missing secret or different token.

## Rollback

Migration `0003_hardening.sql` is additive: `npx wrangler rollback` to the previous Worker version keeps working against the expanded schema. To return to a previous version:

```bash
cd server
npx wrangler deployments list
npx wrangler rollback
```

To remove the Worker completely (after exporting memory): `npx wrangler delete`. The D1 database and Vectorize index remain until deleted manually (guide 18).
