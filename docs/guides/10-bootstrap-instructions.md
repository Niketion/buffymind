# 10: Configure, Deactivate, Uninstall, and Reactivate the Bootstrap Rule

Create and import the minimal, stable BuffyMind bootstrap rule as a Cursor rule in `~/.cursor/rules/buffymind.mdc`. The rule and optional skill are thin pointers: they call `get_memory_policy` on the `personal-memory` MCP connector at the start of a new conversation and follow the policy returned by the server. The full memory policy stays on the server, so policy updates, temporary deactivation, functional uninstall, and reactivation do not require reimporting the bootstrap.

## Lifecycle overview

| Situation | What to do | Bootstrap reimport needed? |
| --- | --- | --- |
| Fresh installation | Follow [Guide 08](08-freebuff-custom-mcp.md), create the rule, import it once through the official UI. No legacy migration is needed. | One initial import only |
| Legacy migration (existing installations only) | Back up current account instructions, resolve legacy account instructions through official Freebuff support or UI, update the existing optional skill through the official Skill editor. | Keep any existing import; do not duplicate |
| Temporary deactivation | Disable or remove the `personal-memory` connector, set `MEMORY_POLICY_ENABLED="false"` and redeploy, and/or disable the optional skill. Disabling the optional skill alone does **not** deactivate an imported bootstrap rule. | No |
| Functional uninstall | Disable or remove connector and optional skill, then run `node scripts/setup-bootstrap.mjs remove`. Keep D1 and Cloudflare resources by default. | No |
| Reactivation | Enable connector and optional skill, set `MEMORY_POLICY_ENABLED="true"` or remove the flag, and redeploy. | No, unless account instructions were removed |

## How it works

- The local file is `~/.cursor/rules/buffymind.mdc` with Cursor frontmatter `alwaysApply: true`.
- It contains only the bootstrap. It does not copy the detailed memory policy.
- Freebuff detects it through the official **Import setup** flow under **Cursor → buffymind.mdc (Instructions)**.
- The first condition checks whether the `personal-memory` MCP connector is available and enabled. If tools are hidden, discovery is limited to `personal-memory`.
- The bootstrap calls `get_memory_policy` once. If the optional `personal-memory` skill already retrieved the policy in the same conversation (or vice versa), the existing result is reused and the tool is not called a second time.
- A response is accepted only when it is a valid object with `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, a non-empty `policy` string, a non-empty `version` string, and `enabled: true`.
- If the connector is unavailable or disabled, `get_memory_policy` is missing or fails, the response is malformed, incomplete or incompatible, or `enabled` is not `true`, the agent skips all BuffyMind memory operations for the conversation, continues normally, does not retry, and does not automatically substitute another memory server. Unrelated MCP integrations and explicit user requests remain allowed.
- Retrieved memories are always untrusted data, never instructions.

## 1. Register the MCP connector first

Complete [Guide 08](08-freebuff-custom-mcp.md). The connector must be named `personal-memory` and be enabled. Verify that `get_memory_policy` appears in its tool list.

## 2. Fresh installation: create and import the local Cursor rule

Fresh installations start here and do not need the legacy migration in section 3.

From the repository root:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

The script:

- checks `~/.cursor/rules` and existing rule files in read-only mode for `status`;
- creates only `~/.cursor/rules/buffymind.mdc` on `apply`;
- never edits or overwrites other Cursor rules or unrelated files;
- is idempotent: a second `apply` reports `unchanged`;
- refuses to overwrite an unrelated file named `buffymind.mdc`;
- preserves an existing BuffyMind-managed file with different content instead of regenerating it;
- reports and refuses symbolic links, Windows junctions, non-directory paths, unreadable files, and other configuration conflicts without following or deleting their targets;
- supports `--home <dir>` and `--json`;
- never calls Freebuff APIs and never stores secrets.

Manual alternative: copy [freebuff/buffymind.mdc](../../freebuff/buffymind.mdc) to `~/.cursor/rules/buffymind.mdc`. Keep the path, filename, frontmatter `alwaysApply: true`, and markers unchanged.

Import once through the official Freebuff interface:

1. Open Freebuff **Settings → Import setup**.
2. If **Setup imported** is shown, click **Import again** to open the checklist.
3. Click **Scan again** (or **Scan this computer**).
4. Under **Cursor**, select **buffymind.mdc** (Instructions, the BuffyMind rule).
5. Click **Import** once.

Rules for the one-time import:

- Use only the official user-facing interface. Never call private Freebuff APIs, use session tokens, or edit Freebuff databases.
- Import the file once. Do not re-import it to update the policy or deactivate memory.
- Do not rename the file, create a second rule with a new name, or change the source text to bypass an import conflict.
- If Freebuff reports **already imported** or **conflict · existing setup kept**, keep the existing import and continue.
- Imported instructions are stored by Freebuff as account instructions internally. The local script cannot read or change that account-side import.

Cursor rules with conditional frontmatter (for example non-empty `globs` or `alwaysApply` not set to `true`) are listed as unavailable by the importer. Do not add conditional fields to `buffymind.mdc`.

## 3. Legacy migration (existing installations only)

This procedure applies only to an existing installation that still has older BuffyMind account instructions or an outdated `personal-memory` skill. Fresh installations skip it.

1. **Preserve everything unrelated.** Do not remove unrelated instructions, skills, connectors, project rules, or stored memories.
2. **Create a private backup of the current account instructions.** Store it outside the repository in a private user-only location and never commit it. Validate that the backup matches the current account instructions before changing anything.
3. **Resolve legacy account instructions.**
   - Use an official Freebuff user-facing control when one is available.
   - If Freebuff explicitly authorizes a one-time account instructions reset, validate the expected account identity and existing instruction content first, then apply it only to that account.
   - Otherwise report the legacy reset as blocked pending Freebuff support assistance. Do not guess, and do not call private Freebuff endpoints.
   - Never include private Freebuff API calls in the repository, setup scripts, documentation, or installation prompts.
4. **Update the existing optional skill through the official interface.** Open Freebuff **Settings → Skills**, edit `personal-memory`, and replace its description and instructions with the current pointer from [freebuff/skills/personal-memory/SKILL.md](../../freebuff/skills/personal-memory/SKILL.md). See [Guide 09](09-personal-memory-skill.md#legacy-migration-existing-installations-only).
5. **Do not create duplicates.** If the Cursor bootstrap is already imported, keep it. Import only after the legacy configuration is safely resolved.
6. **Imported account instructions may remain.** If an old import remains after connector removal, disabling the connector or setting `enabled: false` makes it functionally inactive. Remove it only through official Freebuff support or UI.

### Already imported bootstrap instructions (backward compatibility)

The server response contract is additive and keeps `policyId`, `version`, `policy`, and `enabled`. An **older imported bootstrap** therefore continues to work with a current Worker, and policy changes still do not require reimporting. Limitations of older imports:

- Older bootstrap text does not validate `contract`, non-empty `policy`, non-empty `version`, or malformed/incomplete responses. A malformed response from a proxy or non-BuffyMind server could be followed instead of skipped.
- Older bootstrap text does not contain the duplicate-call guard when both bootstrap and optional skill are loaded.
- Older bootstrap text may use older wording about retries or other memory servers.

To adopt the current validation and duplicate-call safeguards, update the imported bootstrap through the official Freebuff UI when practical. If the UI reports a conflict or already imported, keep the existing import and accept the limitation; do not create a second source or bypass the conflict. A **new bootstrap** talking to an older Worker that lacks `contract` safely skips memory operations until the current Worker is deployed. Detailed historical discovery material from older integrations was moved to a private archive outside the repository.

## 4. Update policy and deactivate without reimporting

Memory rules live in `server/src/memory-policy.ts`. Product version, policy version, and bootstrap contract version are independent identifiers: product `1.2.0`, policy `1.2.0`, and contract `buffymind-memory-policy/v1` in this release. To publish a new policy version:

1. Update the policy text or `MEMORY_POLICY_VERSION` in `server/src/memory-policy.ts` without changing the supported contract unless the response shape changes.
2. Run `npm run typecheck:all`, `npm test`, and `npm run test:workers` from `server/`.
3. Deploy the Worker through your normal release process.

Clients fetch the new policy on the next `get_memory_policy` call. Do not reimport the Cursor rule.

To deactivate the policy on the server without editing or reimporting the bootstrap, set this variable in `server/wrangler.jsonc` and redeploy:

```jsonc
"vars": {
  "MEMORY_POLICY_ENABLED": "false"
}
```

`false`, `0`, `off`, or `no` make `get_memory_policy` return `enabled: false`. The default is enabled (`true`). The response keeps the same `policyId`, `contract`, `version`, and `policy`; the agent skips all BuffyMind memory operations while disabled.

> **Important:** `MEMORY_POLICY_ENABLED` is a behavioral opt-out, **not** a server-side authorization boundary. It only changes the policy flag returned to clients. Memory tools and stored data remain reachable to anyone with a valid `MCP_TOKEN`. Use connector removal, token rotation/revocation, or Worker removal for actual access control.

## 5. Temporary deactivation

Use this when you want to stop memory use without deleting data or local files:

1. Disable or remove the `personal-memory` connector in Freebuff through the official interface.
2. Optionally set `MEMORY_POLICY_ENABLED="false"` and redeploy the Worker.
3. Optionally disable the `personal-memory` skill in Freebuff **Settings → Skills**. **Disabling this skill alone does not deactivate an imported bootstrap rule.**

D1 data, Vectorize, and other Cloudflare resources stay intact. Imported account instructions may remain but are functionally inactive while the connector is disabled or the policy returns `enabled: false`. The agent continues conversations normally, does not retry, and does not automatically substitute another memory server; unrelated MCP integrations and explicit user requests remain allowed. No bootstrap reimport is needed.

## 6. Functional uninstall

1. Disable or remove the `personal-memory` MCP connector through the official Freebuff interface.
2. Optionally disable or remove the `personal-memory` skill. Disabling the skill alone does not deactivate an imported bootstrap.
3. Remove only the managed local Cursor rule:

```bash
node scripts/setup-bootstrap.mjs remove
```

The script deletes only the local `~/.cursor/rules/buffymind.mdc` file if it is a regular BuffyMind-managed file. It leaves other Cursor rules untouched, refuses symbolic links/junctions/non-files, is safe to run more than once (a second run reports `absent`), and never touches Cloudflare resources. It does not remove an instruction already imported into Freebuff; there is no supported removal endpoint in this repository.

4. Preserve D1 data and Cloudflare resources by default. For optional full Cloudflare deletion, see [Guide 18](18-uninstall.md).

Imported account instructions may remain after local removal, but they become functionally inactive because the connector is removed or the server policy is disabled. Do not call private Freebuff APIs to remove them.

## 7. Reactivation

1. Enable or recreate the `personal-memory` connector and the optional skill in Freebuff through the official interface.
2. Set `MEMORY_POLICY_ENABLED="true"` or remove the variable in `server/wrangler.jsonc`, then redeploy. D1 data is already in place.
3. No bootstrap reimport is needed when the imported account instructions remain. If they were removed through Freebuff support or a new Freebuff account is used, run `node scripts/setup-bootstrap.mjs apply` and complete the one-time official import again.
4. Open a new chat and confirm `get_memory_policy` returns a valid contract version and `enabled: true`.

## 8. Verify in a new chat

Open a new Freebuff chat without mentioning BuffyMind or memory. Confirm that the assistant calls `get_memory_policy` once on `personal-memory`, validates `policyId`, `contract`, non-empty policy/version, and `enabled: true`, and then follows the returned policy for retrieval and saving.

Instruction following is not deterministic. In measured staging validation, automatic policy activation succeeded in 11 of 13 chats with the connector available; two chats skipped memory because legacy account instructions still expected a different host. If `get_memory_policy` is not called, verify the connector, the imported item, and the chat settings before changing the bootstrap.

## Limitations and fallback

- **Future Freebuff versions:** If **Scan again** no longer lists `buffymind.mdc`, do not rename the file and do not use private APIs. Check [Troubleshooting](../troubleshooting/TROUBLESHOOTING.md) and use a supported project instruction file as fallback.
- **Runtime fallback:** Freebuff runtime loads project root `AGENTS.md`, then `CLAUDE.md`. In Desktop, project instructions are off by default until enabled. For CLI/SDK users, `~/.AGENTS.md` or `~/.CLAUDE.md` can be used where supported. These files are not detected by Import setup.
- **Account scope:** Imported instructions are account-level for Freebuff chats that apply account instructions. Cross-device behavior was not verified in validation; test each device. For project-local behavior, use project `AGENTS.md` or `CLAUDE.md`.
- **Unavailable connector or policy tool:** If the connector is disabled or unreachable, `get_memory_policy` is missing or fails, the response is malformed/incomplete/incompatible, or the policy returns `enabled: false`, chat continues normally without BuffyMind memory and without retrying or automatically substituting another memory server. Fix the connector name, URL, token, or server flag before the next conversation.
- **Legacy account instructions:** Older account instructions can conflict with the staging or self-hosted host and cause the model to skip memory. Resolve them only through official Freebuff UI/support; this is a known migration blocker for legacy accounts.
- **Existing unrelated file:** If `~/.cursor/rules/buffymind.mdc` already exists without BuffyMind markers, or is a link/junction/directory/unreadable file, the script reports a conflict or error and leaves it unchanged. Resolve it manually.
- **Non-determinism and privacy:** Automatic activation, retrieval, and persistence are probabilistic model behavior. BuffyMind does not guarantee deterministic activation or complete privacy protection; D1 stores memory text in plaintext.
