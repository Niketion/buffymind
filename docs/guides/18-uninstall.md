# 18 — Uninstall and remove

## Goal

Remove BuffyMind from Freebuff and Cloudflare cleanly, after saving a memory export.

## Prerequisites

- Decision to stop using BuffyMind.
- Memory exports of all scopes if data may be needed later (guide 14).
- Wrangler authenticated for Cloudflare removal.

## Steps

1. Export all scopes to private files.
2. Remove or disable the Custom MCP `personal-memory` in Freebuff.
3. Disable or delete the `personal-memory` skill in Freebuff (only if you no longer want it).
4. Remove or replace the BuffyMind Account Instructions with the GET/PUT method, preserving other instructions:
   - GET current `instructions`;
   - PUT `instructions` equal to current text without the BuffyMind policy, or `""` if there is nothing else;
   - keep `expected` equal to the exact current text.
5. Delete the Cloudflare Worker.
6. Delete the Cloudflare D1 database.
7. Optional: delete the Vectorize index if you no longer need it (`npx wrangler vectorize delete buffymind-memory`). This is irreversible.
8. If desired, log out Wrangler or revoke the API token.
8. Local repository files can stay; do not commit backups or tokens.

## Commands

```bash
cd server
npx wrangler delete
npx wrangler d1 delete buffymind-db
npx wrangler vectorize delete buffymind-memory   # optional, irreversible
npx wrangler logout
```

Account instructions API (session token only in memory/environment):

```bash
curl -sS "$REDACTED_API_BASE[redacted-private-endpoint]" \
  -H "Authorization: Bearer $REDACTED_SESSION_TOKEN"

curl -sS -X PUT "$REDACTED_API_BASE[redacted-private-endpoint]" \
  -H "Authorization: Bearer $REDACTED_SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @put-body.json
```

## Expected result

- Freebuff no longer lists or uses the `personal-memory` server/skill/instructions (unless you kept other instructions).
- `npx wrangler delete` removes the Worker; `/mcp` URL no longer exists.
- `npx wrangler d1 list` no longer shows `buffymind-db`.
- Private exports are stored outside the repository.

## Common errors

- Deleting D1 before exporting: data is lost.
- Removing Account Instructions without backup: other instruction text could be lost; always GET and preserve other blocks first.
- Deleting the Worker but leaving the Custom MCP enabled: Freebuff shows connection errors.

## Rollback

Deletion of Worker and D1 is permanent. To use BuffyMind again, redeploy from the repository (guide 07), apply migrations, set `MCP_TOKEN`, re-register the Custom MCP and restore configuration and memory backups (guides 08–10 and 13).
