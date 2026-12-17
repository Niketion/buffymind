# 06 — Secure authentication setup

## Goal

Set the Cloudflare secret `MCP_TOKEN` to protect the `/mcp` endpoint. Without this secret the Worker rejects all MCP requests.

## Prerequisites

- Wrangler authenticated (guide 03).
- Worker configured with `wrangler.jsonc` (guide 04).
- Random number generator (`openssl` or Node.js).

## Steps

1. Generate a random token of at least 32 bytes (64 hex characters recommended).
2. Set it as the Cloudflare secret `MCP_TOKEN` from `server/`.
3. Check that the secret is listed (name only, never the value).
4. For local development create `server/.dev.vars` with `MCP_TOKEN=...` (file ignored by Git).
5. Save the token in the user's password manager, not in repository files.
6. To rotate the token: repeat step 2 and update Freebuff and scripts.

## Commands

```bash
# Generate a token and copy it to the password manager (not to a repo file)
openssl rand -hex 32

cd server
npx wrangler secret put MCP_TOKEN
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
- `wrangler secret list` shows `MCP_TOKEN` without its value.
- `server/.dev.vars` exists only locally and is not tracked by Git.

## Common errors

- Token too short or with spaces: generate a new one.
- `wrangler secret put` run in the wrong folder: run it inside `server/`.
- Token saved by mistake in a file or commit: rotate it immediately with a new `wrangler secret put MCP_TOKEN` and remove the file.

## Rollback

- To change the token, set a new one with `wrangler secret put MCP_TOKEN` and update the clients.
- To block access in an emergency: delete the secret (`npx wrangler secret delete MCP_TOKEN`). Without `MCP_TOKEN` all requests to `/mcp` get `401`.
