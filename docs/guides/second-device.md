# Connect a Second Device

Use this guide to connect another computer to an existing BuffyMind Worker, D1 database, and Vectorize index. Do **not** create a new Worker, D1 database, or Vectorize index, and do not run D1 migrations from the second device.

If you want an AI agent to guide this process, use [prompts/SETUP_NEW_DEVICE.md](../../prompts/SETUP_NEW_DEVICE.md).

## Prerequisites

- An existing, deployed BuffyMind v1.2.0 Worker (`https://<your-worker>.workers.dev/mcp`).
- Your existing member `MCP_TOKEN` from your password manager (never use `MCP_ADMIN_TOKEN` in Freebuff).
- Git, Node.js `>= 22.19.0`, and Freebuff installed on the second computer.

## Steps

1. **Sign in to Freebuff** on the second computer using the same Freebuff account.
2. **Check the `personal-memory` connector:**
   - Open Freebuff **Integrations > Custom** (or MCP connector settings).
   - Confirm that `personal-memory` is present, enabled, and points to your existing `https://<your-worker>.workers.dev/mcp`.
   - If it is missing, register it using the exact name `personal-memory`, your existing `/mcp` URL, and `Authorization: Bearer <MCP_TOKEN>`.
   - Remove any stale local MCP entries pointing to `personal-memory-poc` or a local `@modelcontextprotocol/server-memory`.
3. **Check whether the bootstrap rule is already active:**
   - Imported instructions are account-level in Freebuff, so they may already apply on the second machine.
   - Start a new chat without mentioning BuffyMind and check whether the assistant calls `get_memory_policy` on `personal-memory`.
   - If the bootstrap is not active on this machine (or you are using a separate Freebuff profile), clone the repository, run the setup script, and complete the one-time import:

     ```bash
     git clone https://github.com/Niketion/buffymind.git
     cd buffymind
     node scripts/setup-bootstrap.mjs status
     node scripts/setup-bootstrap.mjs apply
     ```

   - Then open **Freebuff Settings > Import setup > Import again (if shown) > Scan again > Cursor > buffymind.mdc (Instructions) > Import**.
   - If Freebuff reports **already imported** or **conflict · existing setup kept**, keep the existing import. Do not rename the file or create a duplicate rule.
4. **Optional skill check:** The `personal-memory` account skill is optional and not required when the bootstrap is imported. If you already use it on this account and it has outdated instructions, update it through the official Freebuff Skill editor ([Bootstrap and Lifecycle](bootstrap-and-lifecycle.md#optional-personal-memory-account-skill)).
5. **Verify read-only recall:** In a new chat, confirm `get_memory_policy` returns `enabled: true` and ask a question about a fact already stored in your memory (or run a read-only CLI check below).

Note: Cross-device behavior was not verified during v1.2.0 pre-release validation (which ran on a single Windows machine), so test memory recall directly on each new device.

## Optional CLI connectivity check

Windows PowerShell:

```powershell
$env:BUFFYMIND_MCP_URL = "https://<your-worker>.workers.dev/mcp"
$env:BUFFYMIND_MCP_TOKEN = "<existing-MCP_TOKEN>"
node scripts/buffymind.mjs search-memory "preferences" --limit 3
```

macOS and Linux:

```bash
export BUFFYMIND_MCP_URL="https://<your-worker>.workers.dev/mcp"
export BUFFYMIND_MCP_TOKEN="<existing-MCP_TOKEN>"
node scripts/buffymind.mjs search-memory "preferences" --limit 3
```

## Unlinking a second device later

To stop using BuffyMind on just this machine without deleting your shared Cloudflare server or data:

1. Disable the local connector setting if device-local (do not delete shared account settings still used by other devices).
2. Run `node scripts/setup-bootstrap.mjs remove` on this machine to remove the local `~/.cursor/rules/buffymind.mdc` file.

See [Deactivate, Uninstall, and Reactivate](uninstall.md) for full options.
