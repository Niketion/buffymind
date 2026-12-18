# 11: Daily Memory Use

## How BuffyMind behaves in chat

1. At the start of a new chat, Freebuff loads the `personal-memory` skill and Account Instructions.
2. When a request depends on user preferences, work context, tools, or project history, the assistant calls `search_memory` (`mode: "hybrid"`, `limit: 5`, short natural-language query, explicit `scope` when clear).
3. If semantic search is disabled or temporarily unavailable, `search_memory` falls back to D1 FTS5 keyword search (`fallback: true`).
4. Before modifying or deleting facts, the assistant locates exact entity names and observations with `search_nodes` or `open_nodes`.
5. After meaningful exchanges, the assistant stores durable facts in the appropriate scope (`personal`, `professional`, or `project`) and skips secrets, temporary states, and duplicates.
6. FTS5 updates immediately in the same D1 transaction; vector upserts run asynchronously via `ctx.waitUntil` and the 5-minute Cron Trigger. Expect 90 to 180 seconds before a brand-new observation is visible to pure semantic queries; keyword and hybrid fallback find it immediately.

## CLI usage (`scripts/buffymind.mjs`)

Set `BUFFYMIND_MCP_URL` and `BUFFYMIND_MCP_TOKEN` in your shell session. Admin subcommands (`index-status`, `sync-index`) also require `BUFFYMIND_MCP_ADMIN_TOKEN`:

```bash
node scripts/buffymind.mjs search "PostgreSQL"
node scripts/buffymind.mjs search "decision" project
node scripts/buffymind.mjs search-memory "where is project data stored" --scope project --mode hybrid --limit 5
node scripts/buffymind.mjs export-all backups/
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --scope project --rebuild
node scripts/buffymind.mjs sync-index --retry-exhausted
```

`search` calls `search_nodes` (entity-level). `search-memory` calls `search_memory` (observation-level hybrid search).

## Correcting or deleting facts

- Ask the assistant to list or forget specific facts, or call `delete_observations` / `delete_entities` directly.
- To update a fact, add the new observation and delete the superseded one.
- To disable semantic search without touching stored memories, set `SEMANTIC_SEARCH_ENABLED="false"` in `server/wrangler.jsonc` and redeploy.
