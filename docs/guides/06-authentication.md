# 06: Configure Authentication Secrets

BuffyMind uses two Bearer tokens stored as Cloudflare Secrets:
- `MCP_TOKEN` (required): grants Freebuff access to the 13 ordinary tools on `/mcp` (12 memory tools plus `get_memory_policy`). If unset, `/mcp` rejects all requests with `401`.
- `MCP_ADMIN_TOKEN` (recommended): grants CLI access to `index_status`, `sync_index`, and `GET /identity`. Regular AI agents should never receive this token.

## Generate and set secrets

Generate two distinct 32-byte random tokens and store them in your password manager:

```bash
openssl rand -hex 32
```

On Windows without OpenSSL:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Upload both secrets from `server/`:

```bash
cd server
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
npx wrangler secret list
```

For local development, place test tokens in `server/.dev.vars` (gitignored):

```text
MCP_TOKEN=<dev-member-token>
MCP_ADMIN_TOKEN=<dev-admin-token>
```

For a single-token deployment (not recommended for agents), you can omit `MCP_ADMIN_TOKEN` and set `ADMIN_TOOLS_ENABLED="true"` in `wrangler.jsonc` `vars`.

## Rotation and emergency revoke

- **Rotate**: run `npx wrangler secret put MCP_TOKEN` (or `MCP_ADMIN_TOKEN`), then update Freebuff's `personal-memory` header (or local CLI env vars).
- **Emergency lock**: run `npx wrangler secret delete MCP_TOKEN`. All `/mcp` requests immediately return `401`.
