# Architecture

## Components

The Worker is written in TypeScript. It uses Cloudflare’s Agents SDK for the transport, the MCP TypeScript SDK v2 for server tools, and Zod for input validation. Wrangler manages deployment and D1 migrations.

```mermaid
flowchart LR
    FB[Freebuff / AI agent] -->|POST /mcp + MCP_TOKEN| W[Cloudflare Worker]
    CLI[CLI] -->|POST /mcp + MCP_ADMIN_TOKEN| W
    W --> A{Check Bearer token role}
    A -->|missing or wrong| E[401 Unauthorized]
    A -->|member or admin| H[createMcpHandler - Agents SDK]
    H --> S[McpServer - ordinary tools]
    H -->|admin role only| ADM[index_status / sync_index]
    S --> D[(Cloudflare D1 - binding DB)]
    S -->|search_memory| R[Hybrid retrieval engine]
    R --> F[FTS5 keyword index in D1]
    R --> AI[Workers AI - BGE-M3 embeddings]
    R --> V[(Cloudflare Vectorize)]
    D -->|triggers| Q[Vector sync outbox / delete queue in D1]
    Q --> SY[Vector sync]
    SY --> AI
    SY --> V
    S -.->|waitUntil bounded batch| SY
    CRON[Cron Trigger scheduled] --> SY
    CRON --> RC[reconcileVectorState]
    RC --> D
    ADM --> SY
    R -->|verify IDs, scope, content hash| D
    FB -->|skill and instructions| ACC[Freebuff Account]
```

| Component | File | Role |
|---|---|---|
| Worker | `server/src/index.ts` | `/mcp` endpoint, Bearer authentication with member/admin roles, MCP tool registration, `scheduled()` handler |
| Data | `server/src/db.ts` | D1 queries, `batch` transactions, graph search, JSONL import/export |
| Search | `server/src/search/` | Hybrid retrieval: keyword FTS5, semantic Vectorize, RRF, fallback, validation, D1 vector verification |
| Embeddings | `server/src/embeddings/` | `EmbeddingProvider` abstraction, schema version, Cloudflare Workers AI provider |
| Indexing | `server/src/indexing/` | Persistent queues with leases/fencing/retries, backfill/rebuild, cooldown, reconciliation, status monitoring |
| Config | `server/src/config.ts` | Bindings, feature flag, timeouts, limits, cron/retry settings |
| Schema | `server/migrations/0001_init.sql`, `0002_hybrid_search.sql`, `0003_hardening.sql` | Graph tables; FTS5 index, vector state and sync queues; retry/schema fields and `index_meta` |
| Config | `server/wrangler.jsonc.example` | D1 binding `DB`, optional AI and Vectorize bindings, Cron Trigger `*/5 * * * *` |
| Freebuff config | `freebuff/` | Custom MCP example, `personal-memory` skill, Account Instructions |
| Utility | `scripts/buffymind.mjs`, `scripts/benchmark-staging.mjs` | Export/import/search/index CLI; opt-in real staging benchmark |
| Documentation | `docs/`, `prompts/`, `examples/` | Guides, reference, examples, prompts |

## Request flow

1. The client sends `POST /mcp` with header `Authorization: Bearer <token>` and an MCP JSON-RPC body.
2. The Worker accepts only the path `/mcp`. Other paths get `404`.
3. `authorize()` compares the received token with `MCP_ADMIN_TOKEN` (role `admin`) and `MCP_TOKEN` (role `member`) using SHA-256 hashes and a constant-time compare. If the member secret is missing or the token matches neither (when configured), the response is `401` and the MCP handler does not run. With neither admin secret configured, admin tools are not registered unless `ADMIN_TOOLS_ENABLED="true"`.
4. The Worker creates a stateless MCP handler with `createMcpHandler(() => createServer(env, ctx, role), { route: "/mcp" })` from Cloudflare Agents SDK (`agents/mcp/server`).
5. The MCP server runs the requested tool. Ordinary graph tools read or write D1 through the binding `DB`. Write tools schedule one bounded background vector sync batch via `ctx.waitUntil`. `search_memory` runs keyword search in D1 FTS5 and/or semantic search through Workers AI and Vectorize, verifying results against D1. Admin tools (`index_status`, `sync_index`) exist only for the admin role.
6. The response returns to the client as a JSON-RPC result with JSON text content.
7. Separately, `scheduled()` runs on the Cron Trigger: bounded reconciliation of derived state plus one bounded vector sync batch.

See [Hybrid Memory Retrieval Engine](hybrid-search.md) for the search and indexing architecture.

## MCP transport

- Protocol: **MCP Streamable HTTP**, **stateless** mode through `createMcpHandler` from `agents/mcp/server`.
- Clients use POST on `/mcp`. The handler supports the modern MCP protocol (2026-07-28, per-request envelope) and the legacy stateless 2025 fallback (initialize + tools/list + tools/call).
- There are no persistent sessions. Each request is independent. For this reason `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed`.
- The Worker uses no Durable Objects, so it fits the free plan without DO migrations.
- The Agents SDK handler validates Host and Origin. By default it allows localhost and `workers.dev` domains. For a custom domain, add the `allowedHostnames` option to `createMcpHandler` (not present in the current code).

## Authentication

- Scheme: `Authorization: Bearer <MCP_TOKEN>` for ordinary memory tools; `Authorization: Bearer <MCP_ADMIN_TOKEN>` for administrative tools (`index_status`, `sync_index`) and the CLI.
- Tokens are Cloudflare secrets set with `npx wrangler secret put MCP_TOKEN` and `npx wrangler secret put MCP_ADMIN_TOKEN`.
- If `MCP_TOKEN` is not configured, all requests to `/mcp` are rejected with `401`. Admin tools are registered only for the admin role; they are never exposed to an ordinary agent token unless `ADMIN_TOOLS_ENABLED="true"` is explicitly set.
- `401` response: JSON body `{"error":"unauthorized"}` and header `WWW-Authenticate: Bearer realm="buffymind"`.
- Tokens are never written in source code, committed configuration files or logs. The Worker does not log application data and `observability` is disabled.

## Limits and security

- The exposed surface is one authenticated endpoint: 12 ordinary memory tools plus 2 administrative tools (`index_status`, `sync_index`) registered only for the admin role.
- Zod schemas validate inputs with size/count bounds. Scope names use a closed enum.
- Write tools never wait for Workers AI or Vectorize; they schedule a bounded background sync via `ctx.waitUntil`. The Cron Trigger recovers pending, retrying and stale work; exhausted jobs stay in D1.
- Vectorize is eventually consistent: accepted upserts are not marked as proven queryable, and every semantic result is verified against D1 (existence, scope, current content hash, active model/dimensions/schema). No distributed atomicity or exactly-once claim is made.
- D1 queries use prepared statements with bound parameters. FTS5 terms are quoted; SQL injection and FTS operator injection are not possible through query text.
- Multi-row operations use `db.batch()`, which D1 runs atomically. FTS5 and vector outbox triggers run in the same D1 transactions as memory writes.
- `delete_entities` is destructive and removes observations and relations with the entity.
- `import_memory` with `replace` clears only the selected scope before import.
- `search_nodes` keeps the original substring (`LIKE`) search behavior for compatibility. `search_memory` uses FTS5 BM25 keyword search, semantic Vectorize search and RRF hybrid fusion.
- Scope filtering is enforced in SQL, in Vectorize namespaces, and again when verifying results in D1.
- Semantic features are optional: existing installations without `AI`/`VECTORIZE` bindings keep working and hybrid search falls back to keyword.
- Embeddings are generated by Cloudflare Workers AI; vectors are stored in Cloudflare Vectorize; memory text and the authoritative graph stay in Cloudflare D1. Memory text is not encrypted at the application level. Protection relies on Cloudflare, the Bearer token and the agent rules against saving secrets.

See also [Data model](data-model.md), [Hybrid search](hybrid-search.md), [MCP tools](../reference/mcp-tools.md) and [Configuration](../reference/configuration.md).
