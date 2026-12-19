# Deactivate, Uninstall, and Reactivate

Choose the level of removal you need. Functional uninstall stops BuffyMind locally while keeping your D1 data and Cloudflare resources intact. Full Cloudflare deletion is separate and permanent.

## Temporary deactivation (keep data and local files)

1. Disable or remove the `personal-memory` Custom MCP connector in Freebuff.
2. Optionally set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` under `vars` and redeploy.
3. If you enabled the optional `personal-memory` skill, disable it in Freebuff **Settings > Skills**. Disabling the skill alone does not deactivate an imported bootstrap rule.

Your D1 database, Vectorize index, Worker, and local files stay intact. Imported account instructions may remain in Freebuff, but they are functionally inactive while the connector is disabled or the policy returns `enabled: false`.

Remember that `MEMORY_POLICY_ENABLED="false"` is a behavioral opt-out, not a server-side authorization boundary ([Bootstrap and Lifecycle](bootstrap-and-lifecycle.md#temporary-deactivation)). For access control, disable or remove the connector, rotate or delete `MCP_TOKEN`, or remove the Worker.

## Functional uninstall (preserve Cloudflare data)

Back up your memory first if you might want a copy later ([Import and Export](import-and-export.md#export-and-backup)).

1. **Disable or remove the `personal-memory` connector** in Freebuff.
2. **Disable or remove the optional `personal-memory` skill** in Freebuff **Settings > Skills** (if installed).
3. **Remove the local bootstrap rule** from the repository root:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs remove
```

The script deletes only a regular BuffyMind-managed `~/.cursor/rules/buffymind.mdc` file. It leaves all other Cursor rules untouched, refuses symlinks, junctions, directories, and unrelated files, is safe to run more than once, and never touches Cloudflare resources or Freebuff APIs.

4. **Leave Cloudflare resources in place** so your stored memories remain preserved.

Imported account instructions may remain inside Freebuff because this repository does not use private Freebuff APIs. They stay functionally inactive without the connector. To remove them completely from your Freebuff account, use official Freebuff UI controls or Freebuff support.

## Reactivation

1. Re-enable or recreate the `personal-memory` connector (and the optional skill, if you use it) in Freebuff.
2. If you set `MEMORY_POLICY_ENABLED="false"`, change it back to `"true"` (or remove the variable) in `server/wrangler.jsonc` and redeploy.
3. Keep the existing imported bootstrap instructions. No reimport is needed unless they were removed through Freebuff support (in that case, run `node scripts/setup-bootstrap.mjs apply` and import once via **Settings > Import setup**).

Your D1 memories are available immediately once the connector is re-enabled.

## Permanent removal from Cloudflare

Export all three scopes first ([Import and Export](import-and-export.md#export-and-backup)). Deleting D1 without an export permanently destroys all stored memories.

```bash
cd server
npx wrangler delete
npx wrangler d1 delete buffymind-db
npx wrangler vectorize delete buffymind-memory
npx wrangler logout
```

Skip `npx wrangler vectorize delete` if you deployed keyword-only mode. To reinstall later, follow [Getting Started](../GETTING_STARTED.md) and restore from your JSONL backups.
