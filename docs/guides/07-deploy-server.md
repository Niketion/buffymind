# 07: Deploy the MCP Server

Deploy the BuffyMind Worker to Cloudflare and verify the `/mcp` and `/identity` endpoints.

## Prerequisites

- Guides [03](03-wrangler-authentication.md), [04](04-d1-database.md), [05](05-migrations.md), and [06](06-authentication.md) completed.
- `server/wrangler.jsonc` configured with your D1 `database_id`.

## Deploy

From `server/`:

```bash
cd server
npm ci
npm run typecheck:all
npm test
npm run test:workers
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
npx wrangler d1 migrations apply buffymind-db --remote
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

If you want keyword-only search without Workers AI or Vectorize, remove the `ai`, `vectorize`, and `triggers` blocks from `server/wrangler.jsonc` and skip `wrangler vectorize create`.

## Verify deployment

Check `/identity` with the admin token (expect HTTP `200` with `{"service":"buffymind","environment":"production","stagingId":null}`):

```bash
curl -H "Authorization: Bearer <MCP_ADMIN_TOKEN>" https://<worker-name>.<subdomain>.workers.dev/identity
```

Calling `/identity` with `MCP_TOKEN` must return HTTP `404`.

Check that the Cron Trigger (`*/5 * * * *`) is listed in the Cloudflare dashboard (new triggers can take up to 15 minutes to propagate). If the database already contained observations, backfill runs automatically via the Cron Trigger or can be accelerated with the admin CLI (`docs/guides/19-hybrid-search.md`).

## Rollback

Because migrations `0003` through `0006` are additive/trigger-only, rolling back Worker code is safe:

```bash
cd server
npx wrangler deployments list
npx wrangler rollback
```

Note: `createMcpHandler` allows `localhost` and `*.workers.dev` by default. Using a custom domain requires adding `allowedHostnames` in `server/src/index.ts`.
