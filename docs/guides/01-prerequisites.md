# 01: Prerequisites

Verify that your machine has the required toolchain before deploying or connecting BuffyMind.

## Required tools

- **Node.js `>= 22.19.0`** (24 LTS recommended) and **npm**
- **Git**
- **Freebuff** (Desktop or CLI), signed in to the target account
- A **Cloudflare Free account** (only if deploying a new instance; see [Guide 02](02-cloudflare-account.md))

## Verify locally

```bash
node -v
npm -v
git --version
```

If you are deploying a Worker, install the pinned Wrangler version and dependencies in `server/`:

```bash
cd server
npm ci
npx wrangler --version
```

If `node` is not found after installation, reopen your terminal so `PATH` reloads. If Wrangler rejects your Node version, upgrade to Node 22.19.0 or newer.
