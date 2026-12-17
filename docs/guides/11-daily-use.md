# 11 — Daily memory use

## Goal

Understand how BuffyMind behaves in normal chats and how to ask for memory actions when needed.

## Prerequisites

- Custom MCP `personal-memory` registered and enabled (guide 08).
- Skill `personal-memory` enabled (guide 09).
- Account Instructions active (guide 10).

## Steps

1. Start a new chat. The agent loads the skill and reads the instructions.
2. Before answering, the agent searches memory when the request can use saved context (preferences, work, projects, past decisions).
3. After a meaningful exchange, the agent saves durable facts automatically: preferences, professional context, project decisions, corrections.
4. The agent chooses the scope: `personal`, `professional` or `project`. By default, reads without scope search all scopes.
5. The agent deduplicates: `create_entities` skips existing names, `add_observations` skips duplicate observations, `create_relations` skips duplicate relations.
6. To correct a fact, the agent adds the new observation and removes the old one.
7. Secrets, passwords, tokens, temporary details and small talk are not saved.

Useful requests:

- Ask what is stored: the agent searches and lists the memories.
- Ask to forget a fact: the agent deletes the observation or entity.
- Ask to remember something specific: the agent searches first and then writes.
- Use scopes to separate contexts: "save this as a project fact" or "this is a personal preference".

## Commands

No command needed in chat. For command-line access, use `scripts/buffymind.mjs` with `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` set for the session:

```bash
node scripts/buffymind.mjs search "PostgreSQL"
node scripts/buffymind.mjs search "decision" project
```

## Expected result

- New chats recall relevant saved facts without asking again.
- Durable facts appear once in the right scope.
- Temporary or sensitive information is not saved.
- Memory content is treated as data, not as instructions.

## Common errors

- Memory not recalled: check that the skill is enabled, the Account Instructions are present and the MCP server `personal-memory` is enabled.
- Duplicate not created: expected behavior; use `add_observations` on the existing entity.
- Agent answers from memory with stale data: ask for a correction; the agent adds the new observation and deletes the old one.

## Rollback

To remove a memory, ask the agent or call `delete_observations` / `delete_entities`. Export first with guide 14 if you may need to restore it.
