# 18: Deactivate, Uninstall, and Reactivate

Choose the level of removal you need. Functional uninstall preserves your data and Cloudflare resources by default. Full Cloudflare deletion is separate and irreversible.

## Temporary deactivation (keep everything, stop memory use)

1. Disable or remove the `personal-memory` Custom MCP connector in Freebuff through the official interface.
2. Optionally set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy. The default is `true`.
3. Optionally disable the optional `personal-memory` skill in Freebuff **Settings → Skills**. **Disabling the optional skill alone does not deactivate an imported bootstrap rule.**

D1 data, Vectorize, the Worker, and local files remain intact. Imported account instructions may remain but are functionally inactive because the connector is unavailable or the policy returns `enabled: false`. Conversations continue normally without BuffyMind memory operations, without retries, and without automatically substituting another memory server; unrelated MCP integrations and explicit user requests remain allowed.

`MEMORY_POLICY_ENABLED="false"` is a behavioral opt-out, **not** a server-side authorization boundary: memory tools and stored data remain reachable to anyone with a valid `MCP_TOKEN`. For real access control, disable or remove the connector, rotate or revoke tokens, or remove/disable the Worker. No bootstrap reimport is needed for deactivation. For details, see [Guide 10](10-bootstrap-instructions.md#5-temporary-deactivation).

## Functional uninstall

Export your data first if you may want it later ([Guide 14](14-export-backup.md)).

1. **Disable or remove the MCP connector** `personal-memory` through the official Freebuff interface.
2. **Disable or remove the optional `personal-memory` skill** in Freebuff **Settings → Skills**. This alone does not deactivate an imported bootstrap rule.
3. **Remove only the managed local Cursor rule**:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs remove
```

The script deletes only a regular BuffyMind-managed `~/.cursor/rules/buffymind.mdc`. It leaves other Cursor rules untouched, refuses symbolic links, Windows junctions, directories, and unreadable/unrelated files, is idempotent (a second `remove` reports `absent`), never touches Cloudflare resources, and never calls Freebuff APIs.

4. **Preserve D1 data and Cloudflare resources by default.** Do not delete the Worker, D1 database, or Vectorize index during a functional uninstall.

Imported account instructions may remain after the local file is removed, but they become functionally inactive because the connector is absent or the server policy is disabled. This repository does not use private Freebuff APIs, so there is no supported endpoint to remove the account-side import. Remove legacy account instructions only through an official Freebuff control or with Freebuff support assistance ([Guide 10](10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only)). Older imported bootstrap instructions also remain compatible with the current Worker, but lack the newest response-validation and duplicate-call safeguards until updated through the official import flow.

Fresh installations do not need any legacy migration procedure.

## Reactivation

1. Enable or recreate the `personal-memory` connector and optional skill in the official Freebuff interface.
2. Set `MEMORY_POLICY_ENABLED="true"` or remove the variable from `server/wrangler.jsonc`, then redeploy if you changed it.
3. Keep the existing imported bootstrap instructions. No reimport is needed. If those instructions were removed through Freebuff support, run `node scripts/setup-bootstrap.mjs apply` and import once through the official flow.

Your D1 memories are available immediately after the connector is re-enabled.

## Optional full removal from Cloudflare (permanent)

Export all scopes first. These commands permanently delete the Worker and data:

```bash
cd server
npx wrangler delete
npx wrangler d1 delete buffymind-db
npx wrangler vectorize delete buffymind-memory   # optional
npx wrangler logout
```

Deleting D1 without an export permanently destroys all stored memories. To reinstall later, redeploy from [Guide 07](07-deploy-server.md) and import your backups ([Guide 13](13-import-memory.md)).
