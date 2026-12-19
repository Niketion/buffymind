# Bootstrap and Lifecycle

This is the authoritative guide for how BuffyMind activates inside Freebuff, how the server-managed memory policy works, how to update or deactivate it, and how to handle legacy installations.

## How the dynamic policy works

BuffyMind separates the **bootstrap** (a tiny, stable instruction imported once into Freebuff) from the **memory policy** (the full behavioral rules stored on your Cloudflare Worker in `server/src/memory-policy.ts`).

1. On your machine, `scripts/setup-bootstrap.mjs` creates `~/.cursor/rules/buffymind.mdc` with `alwaysApply: true`. Cursor does not need to be installed; Freebuff's **Import setup** scans that path directly.
2. You import `buffymind.mdc` once through Freebuff's official UI (**Settings > Import setup > Scan again > Cursor > buffymind.mdc (Instructions) > Import**).
3. At the start of every new conversation, the bootstrap tells the assistant to check whether the `personal-memory` MCP connector is available and enabled, and to call `get_memory_policy` once.
4. If both the imported bootstrap and the optional `personal-memory` skill are loaded in the same conversation, the second one reuses the already fetched policy instead of calling `get_memory_policy` again.
5. The assistant follows the returned policy only when the response is a valid object containing:
   - `policyId: "buffymind-memory-policy"`
   - `contract: "buffymind-memory-policy/v1"`
   - non-empty `version` and `policy` strings
   - `enabled: true`
6. **Fail-closed behavior:** If the `personal-memory` connector is unavailable or disabled, `get_memory_policy` is missing or fails, the response is malformed/incomplete/incompatible, or `enabled` is not `true`, the assistant skips all BuffyMind memory operations for that conversation, continues normally, does not retry, and does not automatically substitute another memory server. Unrelated MCP integrations and explicit user requests remain allowed.

Because the full rules live on the Worker, policy updates and deactivation never require reimporting `buffymind.mdc`.

## Lifecycle summary

| Scenario | What to do | Reimport bootstrap? |
| --- | --- | --- |
| Fresh installation | Follow [Getting Started](../GETTING_STARTED.md). No legacy migration needed. | Once during setup |
| Policy update | Edit `server/src/memory-policy.ts`, test, and redeploy the Worker. | No |
| Temporary deactivation | Disable/remove the `personal-memory` connector, and/or set `MEMORY_POLICY_ENABLED="false"` and redeploy. | No |
| Functional uninstall | Disable/remove connector and optional skill, then run `node scripts/setup-bootstrap.mjs remove`. D1 data stays intact. | No |
| Reactivation | Re-enable connector (and optional skill if used), set `MEMORY_POLICY_ENABLED="true"` or remove the flag, and redeploy. | No (unless account instructions were removed by Freebuff support) |
| Legacy migration (existing installs only) | Back up old instructions privately, resolve legacy account instructions via official Freebuff UI/support, and update the optional skill via the Skill editor. | Keep existing import; do not duplicate |

## Managing the local bootstrap rule (`setup-bootstrap.mjs`)

Run from the repository root (`buffymind/`):

```bash
# Read-only inspection
node scripts/setup-bootstrap.mjs status

# Create ~/.cursor/rules/buffymind.mdc (idempotent)
node scripts/setup-bootstrap.mjs apply

# Remove only the BuffyMind-managed local rule
node scripts/setup-bootstrap.mjs remove
```

Options: `--home <dir>` overrides the home directory; `--json` prints machine-readable output.

Safety guarantees of the script:
- Touches only `~/.cursor/rules/buffymind.mdc` and never edits or overwrites other Cursor rules.
- Refuses to overwrite an unrelated file named `buffymind.mdc`, preserves a modified BuffyMind-managed file instead of clobbering it, and refuses symbolic links, Windows junctions, directories, or unreadable paths.
- Never calls Freebuff APIs and never stores secrets. It manages only the local file and cannot view or edit account-side imports already stored in Freebuff.

Manual alternative: copy [freebuff/buffymind.mdc](../../freebuff/buffymind.mdc) directly to `~/.cursor/rules/buffymind.mdc` without altering its `alwaysApply: true` frontmatter or markers. Do not add conditional fields like `globs`, or Freebuff's importer will mark the file unavailable.

### One-time import rules

- Use only Freebuff's official UI: **Settings > Import setup > Import again (if shown) > Scan again > Cursor > buffymind.mdc (Instructions) > Import**.
- Never call private or unofficial Freebuff APIs, use session tokens, or edit Freebuff account databases.
- If Freebuff reports **already imported** or **conflict · existing setup kept**, keep the existing import. Never rename `buffymind.mdc` or create a duplicate rule to bypass a conflict.

## Optional `personal-memory` account skill

The imported Cursor bootstrap rule is the primary integration. The `personal-memory` account skill is optional and is not required when the bootstrap rule is imported.

To install it optionally:

1. Open Freebuff **Settings > Skills**.
2. Create a skill named `personal-memory`.
3. Copy the description and body from [freebuff/skills/personal-memory/SKILL.md](../../freebuff/skills/personal-memory/SKILL.md).
4. Enable and save the skill.

Keep in mind:
- The skill is a thin pointer with the same contract validation and policy-reuse rules as the bootstrap. Do not paste full memory rules into the skill.
- **Disabling the optional skill alone does not deactivate an imported bootstrap rule.**

## Updating the memory policy

Product version (`1.2.0`), policy version (`1.2.0`), and response contract (`buffymind-memory-policy/v1`) are independent identifiers.

To update policy behavior:

1. Edit `MEMORY_POLICY_TEXT` (and bump `MEMORY_POLICY_VERSION` if appropriate) in `server/src/memory-policy.ts`.
2. From `server/`, run `npm run typecheck:all`, `npm test`, and `npm run test:workers`.
3. Deploy the Worker (`npm run deploy`).

New conversations receive the updated policy automatically on their next `get_memory_policy` call.

## Temporary deactivation

To pause BuffyMind memory without deleting your Worker, D1 database, or local files:

1. Disable or remove the `personal-memory` connector in Freebuff.
2. Optionally set `MEMORY_POLICY_ENABLED="false"` (or `"0"`, `"off"`, `"no"`) in `server/wrangler.jsonc` under `vars` and redeploy:

```jsonc
"vars": {
  "MEMORY_POLICY_ENABLED": "false"
}
```

3. If you enabled the optional `personal-memory` skill, disable it in **Settings > Skills** as well.

**Important security boundary:** `MEMORY_POLICY_ENABLED="false"` is a **behavioral opt-out, not a server-side authorization boundary**. It tells compliant clients to skip memory operations, but the MCP tools and D1 data remain reachable to anyone holding a valid `MCP_TOKEN`. For actual access control, disable or remove the connector, rotate or delete `MCP_TOKEN`, or remove the Worker.

For full local or Cloudflare removal, see [Deactivate, Uninstall, and Reactivate](uninstall.md).

## Legacy migration (existing installations only)

Fresh v1.2.0 installations do not need this section.

If your Freebuff account has older BuffyMind account instructions or an outdated `personal-memory` skill:

1. **Preserve unrelated settings.** Do not remove unrelated instructions, skills, connectors, or memories.
2. **Back up current account instructions privately** outside the repository.
3. **Resolve legacy account instructions** using official Freebuff UI controls or Freebuff support. Never use unofficial or private Freebuff endpoints. If no self-service reset control is available, treat the legacy reset as blocked pending Freebuff support.
4. **Update the optional skill (if used):** Open Freebuff **Settings > Skills**, edit `personal-memory`, and replace its content with [freebuff/skills/personal-memory/SKILL.md](../../freebuff/skills/personal-memory/SKILL.md). Remove any references to `personal-memory-poc` or local memory servers.

### Backward compatibility of older imported bootstraps

Because `get_memory_policy` only adds fields (`contract`), an older imported bootstrap still works with a v1.2.0 Worker and still receives policy updates without reimporting. However, older imports do not validate `contract` or non-empty fields and do not include the duplicate-call guard when both bootstrap and skill are active. Update through the official UI when practical; if the UI reports a conflict, keep the existing import.

Conversely, a v1.2.0 bootstrap talking to an older Worker that does not return `contract` safely skips memory operations until the Worker is updated.

## Fallback if Freebuff changes Cursor rule import

If a future Freebuff version stops listing `buffymind.mdc` under **Import setup**:

- Do not rename the file or use private APIs.
- Use a supported project-level instruction file (`AGENTS.md` or `CLAUDE.md` in a project root; note that in Freebuff Desktop, project instructions must be enabled explicitly). For CLI/SDK users, `~/.AGENTS.md` or `~/.CLAUDE.md` can be used where supported.
