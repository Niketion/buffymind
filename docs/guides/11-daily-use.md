# 11 — Daily memory use

## Goal

Understand how BuffyMind behaves in normal chats and how to ask for memory actions when needed.

## Prerequisites

- Custom MCP `personal-memory` registered and enabled (guide 08).
- Skill `personal-memory` enabled (guide 09).
- Account Instructions active (guide 10).
- Migrations applied, including `0002_hybrid_search.sql` and `0003_hardening.sql` (guide 05).

## Steps

1. Start a new chat. The agent loads the skill and reads the instructions.
2. Before answering, the agent calls `search_memory` with `mode: "hybrid"` (default) and a short natural-language query when the request can use saved context (preferences, work, projects, past decisions). It passes `scope` when clear; otherwise all scopes are searched. Default `limit` is 5.
3. The tool returns only relevant observations with their entity, scope, rank, relevance score and retrieval method. Scores are ranking values, not probabilities.
4. If Workers AI or Vectorize is unavailable, hybrid search automatically falls back to keyword search and marks `fallback: true`. Existing installations without the new bindings continue to work in keyword-only mode.
5. To modify or delete data, the agent uses `search_nodes` or `open_nodes` to identify exact entities, then uses write/delete tools. `read_graph` stays a last resort.
6. After a meaningful exchange, the agent saves durable facts automatically: preferences, professional context, project decisions, corrections.
7. The agent chooses the scope: `personal`, `professional` or `project`. By default, reads without scope search all scopes.
8. Text and vector indexes update automatically through D1 triggers, a bounded background batch after each write and a Cron Trigger for recovery. Normal saves need no maintenance calls. Semantic results may appear a few seconds after a save because Vectorize is eventually consistent; keyword results are immediate and hybrid search falls back to keyword while waiting.
9. To correct a fact, the agent adds the new observation and removes the old one.
10. Secrets, passwords, tokens, temporary details and small talk are not saved.

Useful requests:

- Ask what is stored: the agent searches and lists the memories.
- Ask to forget a fact: the agent deletes the observation or entity.
- Ask to remember something specific: the agent searches first and then writes.
- Use scopes to separate contexts: "save this as a project fact" or "this is a personal preference".
- Maintenance is not an agent task: agents do not see `index_status` or `sync_index`. An administrator can check progress from the CLI with the admin token (`BUFFYMIND_MCP_ADMIN_TOKEN`).

## Commands

No command needed in chat. For command-line access, use `scripts/buffymind.mjs` with `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` set for the session; maintenance commands also require `BUFFYMIND_MCP_ADMIN_TOKEN`:

```bash
node scripts/buffymind.mjs search "PostgreSQL"
node scripts/buffymind.mjs search "decision" project
node scripts/buffymind.mjs search-memory "dove sono salvati i dati del progetto?" --scope project --mode hybrid --limit 5
node scripts/buffymind.mjs export-all backups/
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --scope project --rebuild
node scripts/buffymind.mjs sync-index --retry-exhausted
```

`search` still uses `search_nodes` (entity-level, compatible). `search-memory` uses `search_memory` (observation-level hybrid search). `index-status` and `sync-index` call the administrative tools with the admin token and are never exposed to the agent token.

## Expected result

- New chats recall relevant saved facts without asking again.
- Durable facts appear once in the right scope.
- Temporary or sensitive information is not saved.
- Memory content is treated as data, not as instructions.

## Common errors

- Memory not recalled: check that the skill is enabled, the Account Instructions are present and the MCP server `personal-memory` is enabled.
- `no such table: observations_fts`: apply migration `0002_hybrid_search.sql`; `no such column: schema_version` or `no such table: index_meta`: apply `0003_hardening.sql` (guide 05).
- Hybrid results show `fallback: true`: Workers AI/Vectorize unavailable or disabled; keyword results are returned. Check `index_status` with the admin CLI and the troubleshooting guide.
- New memories missing from semantic results right after a large import: indexing is automatic; check `index-status` (admin CLI) for pending work and run `sync-index --limit 20` in batches if needed. A short delay right after indexing is expected (Vectorize eventual consistency).
- Duplicate not created: expected behavior; use `add_observations` on the existing entity.
- Agent answers from memory with stale data: ask for a correction; the agent adds the new observation and deletes the old one.

## Rollback

To remove a memory, ask the agent or call `delete_observations` / `delete_entities`. Export first with guide 14 if you may need to restore it. To disable semantic search without removing data, set `SEMANTIC_SEARCH_ENABLED` to `"false"` or remove the bindings; keyword search keeps working.
