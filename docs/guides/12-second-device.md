# 12 — Connect a second device

## Goal

Use the existing BuffyMind instance from another computer **without creating a new Cloudflare infrastructure**. The same memory is shared through the account.

## Prerequisites

- Existing BuffyMind Worker URL and `MCP_TOKEN` (from the password manager).
- Freebuff on the second device with the same account.
- Access to the BuffyMind repository for the skill and instruction files.

## Steps

1. Install Node.js 22.19+ (24 LTS recommended), Git and Freebuff on the second device; sign in with the same Freebuff account.
2. Clone the repository locally to read the documentation and files:
   `git clone https://github.com/Niketion/buffymind.git`
3. Check whether the account already has the Custom MCP `personal-memory` configured and enabled in Freebuff (account-level configuration syncs between devices).
4. If it is missing, register it with guide 08 using the **existing** Worker URL and the **existing** token. Do not create a new Worker or D1 database.
5. Check that the skill account `personal-memory` exists, is enabled and matches `freebuff/skills/personal-memory/SKILL.md`. If missing, add it with guide 09. Do not overwrite other skills.
6. Check that the Account Instructions are active and match `freebuff/account-instructions.md`. If missing, apply them with guide 10. Do not overwrite other account instructions.
7. Do not run migration, deploy or import commands on the Cloudflare side. The second device is only a client.
8. For command-line tools on the second device, set `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` in the session only.

## Commands

Only client-side checks:

```bash
node -v
git clone https://github.com/Niketion/buffymind.git
cd buffymind
node scripts/buffymind.mjs search "pref"
```

The last command requires the two environment variables and a valid token.

## Expected result

- Freebuff on the second device uses the existing `personal-memory` server.
- The skill and Account Instructions come from the account configuration.
- The second device reads the same memory as the first device.
- No new Cloudflare Worker or D1 database is created.

## Common errors

- Tools not visible: the Custom MCP is not registered on the account/device or is disabled. Register it with the existing URL.
- `401`: wrong or old token. Copy the current token from the password manager; do not create a new Cloudflare secret for a client device.
- Different memories: the devices use different accounts or different BuffyMind instances.
- Local Freebuff MCP files still point to `personal-memory-poc`: remove that old server entry from the local Freebuff configuration and use only the remote `personal-memory`.

## Rollback

Remove the Custom MCP from the second device's Freebuff settings, or sign out of Freebuff. Do not delete Cloudflare resources or account skills: they belong to the shared instance.
