# 07 — Deploy the MCP server

## Goal

Publish the BuffyMind Worker on Cloudflare and get the HTTPS URL of the `/mcp` endpoint. This guide is only for a **new infrastructure** (or to update an existing instance).

## Prerequisites

- Guides 03, 04, 05 and 06 completed.
- `server/wrangler.jsonc` with the real `database_id`.
- Dependencies installed in `server/`.

## Steps

1. Open `server/` and check the TypeScript build.
2. Deploy with Wrangler.
3. Note the URL shown (`https://buffymind.<subdomain>.workers.dev`).
4. Apply remote migrations if not done yet (guide 05).
5. Check that the `MCP_TOKEN` secret exists (guide 06).
6. Do not send test requests with real data before configuring Freebuff (guide 08).

## Commands

```bash
cd server
npm ci
npm run typecheck
npm run deploy
npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler secret list
```

`npm run deploy` runs `wrangler deploy`. The public endpoint URL is:

```text
https://<worker-name>.<subdomain>.workers.dev/mcp
```

## Expected result

- `tsc --noEmit` ends with no errors.
- Wrangler shows `Deployed buffymind triggers` and the `*.workers.dev` URL.
- `wrangler secret list` contains `MCP_TOKEN`.
- Remote migrations are applied.

## Common errors

- `Missing entry-point`: run the command from `server/`.
- `no such table`: remote migrations not applied.
- Host rejected by the handler with a custom domain: use the `workers.dev` URL or add `allowedHostnames` to `createMcpHandler`.
- `401` after deploy: missing secret or different token.

## Rollback

To return to a previous version:

```bash
cd server
npx wrangler deployments list
npx wrangler rollback
```

To remove the Worker completely (after exporting memory): `npx wrangler delete`. The D1 database remains until deleted with guide 18.
