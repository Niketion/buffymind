# Daily Use

Once BuffyMind is installed and connected, memory retrieval and saving happen automatically in Freebuff conversations. You can also query, export, and maintain your memory directly from the command line.

## How BuffyMind behaves in chat

1. **Policy load:** At the start of a new conversation, the imported bootstrap rule tells the assistant to call `get_memory_policy` once on `personal-memory`. If the policy is valid and `enabled: true`, the assistant follows it for the rest of the chat. If the connector is disabled, unreachable, or returns `enabled: false`, the assistant skips BuffyMind memory operations and continues normally. See [Bootstrap and Lifecycle](bootstrap-and-lifecycle.md) for the full contract.
2. **Retrieval:** When a question depends on your preferences, work context, tools, or past project decisions, the assistant calls `search_memory` (`mode: "hybrid"`, `limit: 5`) with a short natural-language query. If semantic search is disabled or temporarily unavailable, hybrid search falls back to D1 FTS5 keyword search (`fallback: true`).
3. **Storage:** After meaningful exchanges, the assistant stores durable facts in the appropriate scope (`personal`, `professional`, or `project`). It skips greetings, one-off tasks, temporary states, duplicates, and secrets.
4. **Indexing timing:** Full-text keyword search (FTS5) updates in the same D1 transaction as the write, so new facts are searchable by keyword immediately. Semantic vectors are indexed asynchronously and typically become visible in Vectorize within 90 to 180 seconds.

Because LLM behavior is probabilistic, automatic retrieval and persistence are not guaranteed on every turn. You can always ask the assistant explicitly to remember, list, update, or forget a specific fact.

## Memory scopes

BuffyMind separates memories into three scopes:

| Scope | Typical content |
| --- | --- |
| `personal` | Preferences, habits, communication style, personal goals. Default for writes and exports. |
| `professional` | Role, skills, work context, colleagues, clients. |
| `project` | Projects, architecture decisions, tech stack choices, status. |

Read tools (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`) search across all three scopes when `scope` is omitted. Passing a specific `scope` narrows results and reduces Vectorize query usage.

## Editing and deleting facts

- **Inspect what is stored:** Ask the assistant what it remembers about a topic, or search from the CLI.
- **Correct a fact:** Tell the assistant the updated fact. The memory policy instructs it to add the new observation first and then delete the outdated one with `delete_observations`.
- **Forget a fact:** Ask the assistant to forget a specific fact or entity, or call `delete_observations` / `delete_entities` directly.

## CLI usage (`scripts/buffymind.mjs`)

The repository includes a Node.js CLI for searching, exporting, importing, and checking index health over `/mcp`.

Set your endpoint URL and member token in the current shell session (never commit tokens to files):

Windows PowerShell:

```powershell
$env:BUFFYMIND_MCP_URL = "https://<your-worker>.workers.dev/mcp"
$env:BUFFYMIND_MCP_TOKEN = "<MCP_TOKEN>"
```

macOS and Linux:

```bash
export BUFFYMIND_MCP_URL="https://<your-worker>.workers.dev/mcp"
export BUFFYMIND_MCP_TOKEN="<MCP_TOKEN>"
```

Ordinary commands (member token):

```bash
# Entity-level substring search (calls search_nodes)
node scripts/buffymind.mjs search "PostgreSQL"
node scripts/buffymind.mjs search "decision" project

# Observation-level hybrid search (calls search_memory)
node scripts/buffymind.mjs search-memory "where is project data stored" --scope project --mode hybrid --limit 5

# Export all three scopes to a local folder outside the repo
node scripts/buffymind.mjs export-all ../buffymind-backups/
```

Administrative commands (`index-status`, `sync-index`) also require `BUFFYMIND_MCP_ADMIN_TOKEN` set to your Worker's `MCP_ADMIN_TOKEN` secret:

```bash
node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --scope project --rebuild
node scripts/buffymind.mjs sync-index --retry-exhausted
```

## Quick toggles

- **Pause memory behavior without deleting data:** Disable the `personal-memory` connector in Freebuff, or set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy. See [Bootstrap and Lifecycle](bootstrap-and-lifecycle.md#temporary-deactivation).
- **Disable semantic search while keeping keyword search:** Set `SEMANTIC_SEARCH_ENABLED="false"` in `server/wrangler.jsonc` and redeploy. Stored D1 memories remain untouched.
