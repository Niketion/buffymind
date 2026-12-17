# 01 — Prerequisites

## Goal

Check that the computer has the tools needed to install, deploy or use BuffyMind.

## Prerequisites

- Internet connection.
- Permission to install software and run terminal commands.

## Steps

1. Install **Node.js 22.19+** (24 LTS recommended) and npm from <https://nodejs.org/> to run the version of Wrangler locked by the project.
2. Install **Git** from <https://git-scm.com/>.
3. Install **Freebuff Desktop** (or use the Freebuff CLI) and sign in with the account that will use memory.
4. Check the tool versions in the terminal.
5. (Only to create a new instance) Create a free Cloudflare account with guide 02.

## Commands

```bash
node -v
npm -v
git --version
```

To deploy BuffyMind, install Wrangler locally if it’s missing. From the root of your BuffyMind checkout, run the following commands. `npm ci` installs the project’s locked Wrangler version.

```bash
cd server
npm ci
npx wrangler --version
```

## Expected result

- `node -v` shows `v22.19.0` or later.
- `npm -v` and `git --version` show version numbers. If you’re deploying, `npx wrangler --version` shows the installed Wrangler version.
- Freebuff is open and the account is signed in.

## Common errors

- `node: command not found`: Node is not in PATH. Reopen the terminal after installation.
- If Wrangler rejects your Node.js version, update Node.js to meet the requirement above.
- Freebuff cannot connect: check network, firewall or VPN.

## Rollback

No permanent change; no rollback needed.
