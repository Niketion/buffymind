# 12: Connect a Second Device

Reuse your existing BuffyMind Worker, D1 database, and Vectorize index from another computer. Do not deploy a new Worker or run D1 migrations from a client device.

## Steps

1. Install Node.js `>= 22.19.0`, Git, and Freebuff on the second machine, and sign in with the same Freebuff account.
2. Check Freebuff settings:
   - Confirm the remote Custom MCP `personal-memory` is enabled and points to your existing `https://<worker-host>/mcp`. If missing, register it using [Guide 08](08-freebuff-custom-mcp.md) with your existing `MCP_TOKEN` from your password manager.
   - Confirm the `personal-memory` skill is enabled ([Guide 09](09-personal-memory-skill.md)).
   - Confirm Account Instructions include the BuffyMind policy ([Guide 10](10-account-instructions.md)).
3. Remove any stale local MCP entries pointing to `personal-memory-poc` or local `@modelcontextprotocol/server-memory`.

## Optional CLI check

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind
export BUFFYMIND_MCP_URL="https://<worker-host>/mcp"
export BUFFYMIND_MCP_TOKEN="<existing-MCP_TOKEN>"
node scripts/buffymind.mjs search-memory "preferences" --limit 3
```

To unlink the second device later, sign out of Freebuff or disable the local connector. Do not delete Cloudflare resources or account-level skills that belong to the shared instance.
