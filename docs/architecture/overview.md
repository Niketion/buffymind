# Architecture

## Components

The Worker is written in TypeScript. It uses Cloudflare’s Agents SDK for the transport, the MCP TypeScript SDK v2 for server tools, and Zod for input validation. Wrangler manages deployment and D1 migrations.

```mermaid
flowchart LR
    FB[Freebuff / AI agent] -->|POST /mcp + Bearer| W[Cloudflare Worker]
    W --> A{Check MCP_TOKEN}
    A -->|missing or wrong| E[401 Unauthorized]
    A -->|valid| H[createMcpHandler - Agents SDK]
    H --> S[McpServer - BuffyMind tools]
    S --> D[(Cloudflare D1 - binding DB)]
    FB -->|skill and instructions| ACC[Freebuff Account]
```

| Component | File | Role |
|---|---|---|
| Worker | `server/src/index.ts` | `/mcp` endpoint, Bearer authentication, MCP tool registration |
| Data | `server/src/db.ts` | D1 queries, `batch` transactions, search, JSONL import/export |
| Schema | `server/migrations/0001_init.sql` | Tables `entities`, `observations`, `relations` |
| Config | `server/wrangler.jsonc.example` | D1 binding `DB`, worker name, compatibility |
| Freebuff config | `freebuff/` | Custom MCP example, `personal-memory` skill, Account Instructions |
| Utility | `scripts/buffymind.mjs` | Export, import and search from the command line |
| Documentation | `docs/`, `prompts/`, `examples/` | Guides, reference, examples, prompts |

## Request flow

1. The client sends `POST /mcp` with header `Authorization: Bearer <token>` and an MCP JSON-RPC body.
2. The Worker accepts only the path `/mcp`. Other paths get `404`.
3. `authorize()` checks that `env.MCP_TOKEN` exists and that the received token matches. The comparison uses SHA-256 hashes and a constant-time compare. If the secret is missing or the token is wrong, the response is `401` and the MCP handler does not run.
4. The Worker creates a stateless MCP handler with `createMcpHandler(() => createServer(env.DB), { route: "/mcp" })` from Cloudflare Agents SDK (`agents/mcp/server`).
5. The MCP server, built with `@modelcontextprotocol/server`, runs the requested tool and reads or writes D1 through the binding `DB`.
6. The response returns to the client as a JSON-RPC result with JSON text content.

## MCP transport

- Protocol: **MCP Streamable HTTP**, **stateless** mode through `createMcpHandler` from `agents/mcp/server`.
- Clients use POST on `/mcp`. The handler supports the modern MCP protocol (2026-07-28, per-request envelope) and the legacy stateless 2025 fallback (initialize + tools/list + tools/call).
- There are no persistent sessions. Each request is independent. For this reason `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed`.
- The Worker uses no Durable Objects, so it fits the free plan without DO migrations.
- The Agents SDK handler validates Host and Origin. By default it allows localhost and `workers.dev` domains. For a custom domain, add the `allowedHostnames` option to `createMcpHandler` (not present in the current code).

## Authentication

- Scheme: `Authorization: Bearer <MCP_TOKEN>`.
- The token is a Cloudflare secret named `MCP_TOKEN`, set with `npx wrangler secret put MCP_TOKEN`.
- If `MCP_TOKEN` is not configured, all requests to `/mcp` are rejected with `401`.
- `401` response: JSON body `{"error":"unauthorized"}` and header `WWW-Authenticate: Bearer realm="buffymind"`.
- The token is never written in source code, committed configuration files or logs. The Worker does not log application data and `observability` is disabled.

## Limits and security

- The exposed surface is one authenticated endpoint with 11 tools.
- Zod schemas validate inputs. Scope names use a closed enum.
- D1 queries use prepared statements with bound parameters.
- Multi-row operations use `db.batch()`, which D1 runs atomically.
- `delete_entities` is destructive and removes observations and relations with the entity.
- `import_memory` with `replace` clears only the selected scope before import.
- Search is textual (`LIKE`), not semantic.
- Memory text is not encrypted at the application level. Protection relies on Cloudflare, the Bearer token and the agent rules against saving secrets.

See also [Data model](data-model.md), [MCP tools](../reference/mcp-tools.md) and [Configuration](../reference/configuration.md).
