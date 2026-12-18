# 03: Authenticate Wrangler

Connect Wrangler to your Cloudflare account without storing credentials in the repository.

## Interactive login

```bash
cd server
npm ci
npx wrangler login
npx wrangler whoami
```

`npx wrangler whoami` should print your account name and email.

## Headless / CI alternative

Create a Cloudflare API token scoped to Workers Scripts, D1, and Vectorize, and export it only in your shell session:

```bash
export CLOUDFLARE_API_TOKEN="<api-token>"
npx wrangler whoami
```

Never write API tokens into repository files.

## Sign out

```bash
npx wrangler logout
```

Logging out does not delete any deployed Worker, D1 database, or Vectorize index.
