# 03 — Authenticate Wrangler

## Goal

Connect Wrangler to the Cloudflare account without saving credentials in the repository.

## Prerequisites

- Cloudflare account (guide 02).
- Cloned project with the `server/` folder.
- Node.js and npm installed.

## Steps

1. Open a terminal in the `server/` folder of the repository.
2. Install dependencies if not done yet.
3. Start the interactive browser login.
4. Check the authenticated account.
5. Do not save login tokens or output in project files.

## Commands

```bash
cd server
npm ci
npx wrangler login
npx wrangler whoami
```

Alternative for automated environments: create a Cloudflare API token with minimal permissions (Workers Scripts and D1) and pass it as a session environment variable. Do not write it to committed files.

```bash
export CLOUDFLARE_API_TOKEN="<api-token>"
npx wrangler whoami
```

## Expected result

- The browser asks to authorize Wrangler and shows a confirmation page.
- `npx wrangler whoami` shows the correct account and email.

## Common errors

- No browser available: use the API token with `CLOUDFLARE_API_TOKEN`.
- `Authentication error`: repeat `npx wrangler login` or check token permissions.
- Network or corporate proxy issue: configure the proxy or use another network.

## Rollback

```bash
npx wrangler logout
```

For an API token, revoke it in the Cloudflare dashboard. Logout deletes neither the Worker nor the database.
