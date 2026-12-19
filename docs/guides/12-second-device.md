# 12: Connect a Second Device

Reuse your existing BuffyMind Worker, D1 database, and Vectorize index from another computer. Do not deploy a new Worker or run D1 migrations from a client device.

## Steps

1. Install Node.js `>= 22.19.0`, Git, and Freebuff on the second machine, and sign in with the same Freebuff account.
2. Check Freebuff settings:
   - Confirm the remote Custom MCP `personal-memory` is enabled and points to your existing `https://<worker-host>/mcp`. If missing, register it using [Guide 08](08-freebuff-custom-mcp.md) with your existing `MCP_TOKEN` from your password manager.
   - Confirm the imported Cursor bootstrap rule is active. Imported instructions are account-level for Freebuff chats that apply account instructions. If the rule is not active or this is a new Freebuff profile, run `node scripts/setup-bootstrap.mjs apply` on the new machine to create `~/.cursor/rules/buffymind.mdc`, then follow **Settings → Import setup → Import again (if shown) → Scan again → Cursor → buffymind.mdc (Instructions) → Import** ([Guide 10](10-bootstrap-instructions.md)).
   - If Import setup reports **already imported** or **conflict · existing setup kept**, keep the existing import. Do not rename the file, create a second rule, or call private APIs.
   - The `personal-memory` account skill is optional ([Guide 09](09-personal-memory-skill.md)); it is not required when the bootstrap rule is imported.
3. Remove any stale local MCP entries pointing to `personal-memory-poc` or local `@modelcontextprotocol/server-memory`.
4. Open a new chat and confirm that the assistant calls `get_memory_policy` once on `personal-memory` and receives a valid response with `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, non-empty `version` and `policy`, and `enabled: true`. If the connector is unavailable or disabled, the tool is missing or fails, the response is malformed/incomplete/incompatible, or the policy returns `enabled: false`, the assistant skips BuffyMind memory operations, continues normally, does not retry, and does not automatically substitute another memory server; unrelated MCP integrations and explicit user requests remain allowed. Fresh installations on a new account do not need legacy migration; existing accounts with old BuffyMind instructions follow [Guide 10](10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only).

## Optional CLI check

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind
export BUFFYMIND_MCP_URL="https://<worker-host>/mcp"
export BUFFYMIND_MCP_TOKEN="<existing-MCP_TOKEN>"
node scripts/buffymind.mjs search-memory "preferences" --limit 3
```

To deactivate or unlink the second device later, disable the local connector or the optional skill. For a functional uninstall, also run `node scripts/setup-bootstrap.mjs remove` on that machine and keep Cloudflare resources by default; see [Guide 18](18-uninstall.md). Do not delete shared account settings that belong to the instance. Removing the local `buffymind.mdc` file does not remove an account-level import; imported account instructions may remain but are functionally inactive while the connector is disabled. To reactivate, re-enable the connector and skill; no bootstrap reimport is needed.
