# 06 — Secure authentication setup

## Goal

Set the Cloudflare secret `MCP_TOKEN` to protect the `/mcp` endpoint, plus an optional separate `MCP_ADMIN_TOKEN` for administrative tools (`index_status`, `sync_index`). Without `MCP_TOKEN` the Worker rejects all MCP requests.

## Prerequisites

- Wrangler authenticated (guide 03).
- Worker configured with `wrangler.jsonc` (guide 04).
- Random number generator (`openssl` or Node.js).

## Steps

1. Generate a random token of at least 32 bytes (64 hex characters recommended) for `MCP_TOKEN`, used by Freebuff for ordinary memory tools.
2. Set it as the Cloudflare secret `MCP_TOKEN` from `server/`.
3. Generate a second, different random token for `MCP_ADMIN_TOKEN` and set it with `npx wrangler secret put MCP_ADMIN_TOKEN`. Only the CLI needs this token; agents must not have it. Without `MCP_ADMIN_TOKEN`, admin tools stay hidden unless `ADMIN_TOOLS_ENABLED="true"` is set explicitly for a single-token deployment.
4. Check that both secrets are listed (names only, never the values).
5. For local development create `server/.dev.vars` with `MCP_TOKEN=...` and optionally `MCP_ADMIN_TOKEN=...` (file ignored by Git).
6. Save the tokens in the user's password manager, not in repository files.
7. To rotate a token: repeat the secret command and update Freebuff (member token) or the local CLI variables (admin token).

## Commands

```bash
# Generate a token and copy it to the password manager (not to a repo file)
openssl rand -hex 32

cd server
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
npx wrangler secret list

# Local development only (uncommitted file)
printf 'MCP_TOKEN=%s\n' "<token>" > .dev.vars
```

On Windows without OpenSSL:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## Expected result

- `wrangler secret put` asks for the value and confirms installation.
- `wrangler secret list` shows `MCP_TOKEN` and `MCP_ADMIN_TOKEN` without values.
- `server/.dev.vars` exists only locally and is not tracked by Git.

## Common errors

- Token too short or with spaces: generate a new one.
- `wrangler secret put` run in the wrong folder: run it inside `server/`.
- Token saved by mistake in a file or commit: rotate it immediately with a new `wrangler secret put MCP_TOKEN` and remove the file.

## Rollback

- To change the token, set a new one with `wrangler secret put MCP_TOKEN` and update the clients.
- To block access in an emergency: delete the secret (`npx wrangler secret delete MCP_TOKEN`). Without `MCP_TOKEN` all requests to `/mcp` get `401`.
