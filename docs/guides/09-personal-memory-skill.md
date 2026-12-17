# 09 — Configure the personal-memory skill

## Goal

Configure the final `personal-memory` skill in the Freebuff account, enabled and bound only to the BuffyMind MCP server.

## Prerequisites

- Custom MCP `personal-memory` registered (guide 08).
- File `freebuff/skills/personal-memory/SKILL.md` in the repository.

## Steps

1. Open Freebuff → Settings → Skills.
2. Create or edit the skill with exact name `personal-memory`.
3. Copy description and instructions from `freebuff/skills/personal-memory/SKILL.md` (without the `---` front matter block if the UI requires it).
4. Make sure the skill is **enabled** (`enabled: true`).
5. Check that the instructions contain:
   - use only the BuffyMind MCP server `personal-memory`;
   - do not use `personal-memory-poc` or local servers;
   - the tool list `search_nodes`, `open_nodes`, `read_graph`, `create_entities`, `create_relations`, `add_observations`, `delete_*`, `export_memory`, `import_memory`;
   - the three scopes `personal`, `professional`, `project`;
   - automatic loading at the start of each conversation and automatic updates.
6. Save and sync. Freebuff syncs account skills between web and Desktop.
7. In a new chat the skill is offered with name and description; the agent loads it with `cloud_read_skill` at the start of the conversation.

English translation of the skill description:

```text
Use this skill in every conversation. Load it automatically at the start of each new chat, retrieve relevant memories from the BuffyMind MCP server (personal-memory) before answering, and automatically save new durable facts without waiting for the user to ask.
```

Copy the verified Italian text from the [bundled skill](../../freebuff/skills/personal-memory/SKILL.md) to match the verified account configuration.

## Commands

No mandatory command. The skill can also be managed through the cloud API `[redacted-private-endpoint]` (the method used for the verified setup):

- `GET [redacted-private-endpoint]`
- `PUT [redacted-private-endpoint]` with the full document `{ revision, settings: { skills: [...] } }` and `enabled: true` on the skill.

Do not save session tokens or credentials in repository files.

## Expected result

- The `personal-memory` skill is present, enabled, with the updated description and instructions.
- Other account skills (for example `find-skills`) are unchanged.
- The instructions name only the `personal-memory` server (BuffyMind).

## Common errors

- Skill disabled: the model does not see it. Enable it.
- Description without "caricala automaticamente all'inizio di ogni nuova chat": automatic loading is less reliable.
- Instructions that mention `personal-memory-poc` or local servers: replace them with the final file.
- A save that sets `enabled: false`: check the state after saving and enable it again.

## Rollback

Disable or restore the previous skill version from account settings. Memory and Worker are untouched.
