# 09: Optional `personal-memory` Account Skill

The primary integration is the Cursor bootstrap rule from [Guide 10](10-bootstrap-instructions.md). The account skill is optional and is not required when the bootstrap rule is imported.

## Fresh installation

1. Open Freebuff **Settings → Skills**.
2. Create a skill named `personal-memory`.
3. Copy the description and instructions from [freebuff/skills/personal-memory/SKILL.md](../../freebuff/skills/personal-memory/SKILL.md).
4. Enable and save the skill.

The skill is a minimal pointer. It first checks whether the `personal-memory` connector is available and enabled, then calls `get_memory_policy` once and follows the returned policy. Do not copy or edit policy rules inside the skill.

## Legacy migration (existing installations only)

Fresh installations do not need this procedure.

If your account already has an outdated `personal-memory` skill:

1. Preserve all unrelated skills, connectors, instructions, and memories.
2. Open Freebuff **Settings → Skills** and edit the existing `personal-memory` skill through the official interface.
3. Replace its description and instructions with the current pointer from [freebuff/skills/personal-memory/SKILL.md](../../freebuff/skills/personal-memory/SKILL.md).
4. Save the skill and verify it is enabled if you want to keep using it.

Use only the official Freebuff interface. Never edit skills through private Freebuff APIs or account databases. For legacy account instructions, follow [Guide 10](10-bootstrap-instructions.md#legacy-migration-existing-installations-only).

## Compatibility and opt-out

- The skill is optional. If it is unavailable or disabled, the imported bootstrap rule still works.
- If the connector is unavailable or disabled, `get_memory_policy` is missing, the call fails, or the policy returns `enabled: false`, the agent skips all BuffyMind memory operations for that conversation, continues normally, does not retry, and does not use other memory servers.
- Do not configure skills through unofficial or private HTTP endpoints. Use only the Freebuff interface.
- Policy updates are served by `get_memory_policy`; the skill does not need to be updated or reinstalled for policy changes.
- To deactivate or uninstall, disable or delete the skill in Freebuff **Settings → Skills**. Your Worker and D1 data are unaffected. Imported account instructions may remain but are functionally inactive when the connector is removed or the server policy is disabled.
- To reactivate, re-enable or recreate the skill. No bootstrap reimport is required.

## Common issues

- Skill saved with `enabled: false`: re-enable it in settings.
- Instructions referencing `personal-memory-poc` or local memory servers: replace with the current pointer file through the official Skill editor.
- Skill not loaded: this is not a failure when the Cursor bootstrap rule is imported and `get_memory_policy` is called.
