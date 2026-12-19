# Architecture Overview

BuffyMind is a TypeScript Cloudflare Worker using the Cloudflare Agents SDK (`agents/mcp/server`) for stateless MCP Streamable HTTP transport, the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`) for tool registration, and Zod for input validation. Current product version: `1.2.1`.

## Components

```mermaid
flowchart LR
    Bootstrap["Freebuff bootstrap / optional skill"] -->|"get_memory_policy once"| W["Cloudflare Worker"]
    Bootstrap -->|"memory tools only when valid and enabled"| W
    CLI["Admin CLI"] -->|"POST /mcp or GET /identity + MCP_ADMIN_TOKEN"| W
    W --> A{"Bearer auth + role"}
    A -->|"invalid"| E["401 Unauthorized"]
    A -->|"member or admin"| H["createMcpHandler (stateless)"]
    H --> P["Dynamic policy source (policyId, contract, version, enabled)"]
    H --> S["13 ordinary tools (12 memory + get_memory_policy)"]
    H -->|"admin only"| ADM["index_status / sync_index"]
    S --> D[("Cloudflare D1 (DB binding)")]
    S -->|"search_memory"| R["Hybrid search engine"]
    R --> F["D1 FTS5 index"]
    R --> AI["Workers AI (@cf/baai/bge-m3)"]
    R --> V[("Cloudflare Vectorize")]
    D -->|"SQLite triggers"| Q["vector_outbox / vector_delete_queue / vector_tombstones"]
    Q --> SY["Vector sync worker"]
    SY --> AI
    SY --> V
    S -.->|"ctx.waitUntil (bounded batch)"| SY
    CRON["Cron Trigger (*/5 * * * * )"] --> RC["reconcileVectorState"]
    CRON --> SY
    RC --> D
    R -->|"verify existence, scope, model, hash"| D
```

| Component | Path | Responsibility |
| --- | --- | --- |
| Worker entry | `server/src/index.ts` | `/mcp` and `/identity` routing, constant-time Bearer auth (`member`/`admin`), tool registration, `scheduled()` cron handler |
| Product version | `server/src/version.ts` | MCP server metadata version (`1.2.1`), kept in sync with `server/package.json` |
| Graph storage | `server/src/db.ts` | D1 queries, atomic `db.batch()` writes, `search_nodes`, JSONL import/export |
| Dynamic policy | `server/src/memory-policy.ts` | Versioned policy source (`get_memory_policy`) with `policyId`, `contract`, `version`, `policy`, and `enabled`; no D1, AI, or Vectorize dependency |
| Search engine | `server/src/search/` | FTS5/BM25 keyword search, Workers AI + Vectorize semantic search, multi-token hybrid gating, RRF (`k=60`), fallback, Zod schemas |
| Embeddings | `server/src/embeddings/` | `EmbeddingProvider` interface, text builder, schema version (`v1`), Workers AI adapter with batching and timeouts |
| Vector indexing | `server/src/indexing/` | Persistent queue worker (`sync.ts`), leases/fencing, tombstones + double `getByIds` confirmation, status/rebuild/cooldown/reconciliation (`reindex.ts`) |
| Configuration | `server/src/config.ts` | Env parsing, clamping, defaults, feature flags |
| Migrations | `server/migrations/0001` to `0006` | Graph schema, FTS5 + sync queues, hardening (`schema_version`, `exhausted_at`, `index_meta`), `vector_tombstones`, retry-reset trigger, `entity_type` reindex trigger |
| Wrangler config | `server/wrangler.jsonc.example` | `DB` binding, optional `AI` and `VECTORIZE` bindings, Cron Trigger `*/5 * * * *`, v1.2.0 defaults |
| Freebuff assets | `freebuff/`, `scripts/setup-bootstrap.mjs` | Minimal Cursor bootstrap rule (`buffymind.mdc`), optional `personal-memory` skill pointer, Custom MCP template, safe local Cursor rule setup helper |
| CLI & benchmark | `scripts/buffymind.mjs`, `scripts/benchmark-staging.mjs`, `scripts/benchmark-calibration.mjs` | Export/import/search/admin CLI, opt-in real staging benchmark, pure threshold recalculation helpers |

## Bootstrap and Dynamic Policy Flow

1. Freebuff loads the imported bootstrap rule and/or the optional `personal-memory` skill.
2. The agent checks that the `personal-memory` MCP connector is available and enabled. Hidden tools are discovered with `search_mcp_tools`, restricted to `personal-memory`.
3. The first component that needs policy calls `get_memory_policy` once. If the other component is also present and the policy was already retrieved in the conversation, it reuses the result and does not call again.
4. The agent accepts the policy only when the response is a valid object with `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, non-empty `policy` and `version` strings, and `enabled: true`.
5. If the connector is unavailable, the tool is missing or fails, the response is malformed/incomplete/incompatible, or `enabled` is not `true`, the agent skips all BuffyMind memory operations for that conversation, continues normally, does not retry, and does not automatically substitute another memory server. Unrelated MCP integrations and explicit user requests remain allowed.
6. When enabled, the agent follows the returned policy for retrieval, writes, updates, privacy, and untrusted-data handling.

The bootstrap is deliberately minimal and stable. Policy text, contract, and enabled flag are served by the Worker, so policy changes and deactivation do not require reimporting the bootstrap. Disabling the optional skill alone does not deactivate an imported bootstrap rule.

### Compatibility and Lifecycle Limits

- **Backward compatibility:** Older imported bootstrap instructions continue to work with new Workers because the response keeps `policyId`, `version`, `policy`, and `enabled` and only adds `contract`. Those older instructions do not validate `contract` or non-empty fields and do not contain the duplicate-call guard; adopting those safeguards requires updating the bootstrap import through the official Freebuff UI. A new bootstrap against an older Worker without `contract` skips memory safely until the Worker is updated.
- **Behavioral opt-out vs authorization:** `MEMORY_POLICY_ENABLED="false"` changes only the advertised policy (`enabled: false`). It is a behavioral opt-out, not a server-side authorization boundary: memory tools and stored data remain reachable to anyone with a valid `MCP_TOKEN`. For actual access control, disable or remove the connector, rotate or revoke tokens, or remove/disable the Worker.
- **Legacy account instructions:** Existing accounts may still contain older BuffyMind account instructions. Resolve them only through official Freebuff UI controls or support; the repository does not use unofficial APIs. See [Bootstrap and Lifecycle](../guides/bootstrap-and-lifecycle.md#legacy-migration-existing-installations-only).

## Request Flow

1. **Routing**:
   - `GET /identity`: Admin-only identity probe. Returns `405` for non-GET, `401` if unauthenticated, `404` for a regular `member` token, and `200` JSON (`{ service: "buffymind", environment, stagingId }`, `cache-control: no-store`) for `admin`.
   - `/mcp`: MCP Streamable HTTP endpoint. Any other path returns `404`.
2. **Authentication**: `authorize()` hashes the provided Bearer token and configured secrets with SHA-256 and compares them in constant time:
   - Matches `MCP_ADMIN_TOKEN`: role `admin`.
   - Matches `MCP_TOKEN`: role `admin` only if `ADMIN_TOOLS_ENABLED="true"`, otherwise `member`.
   - Missing `MCP_TOKEN` or no match: `401` with `{"error":"unauthorized"}` and `WWW-Authenticate: Bearer realm="buffymind"`.
3. **MCP dispatch**: `createMcpHandler(() => createServer(env, ctx, role), { route: "/mcp" })` handles stateless JSON-RPC requests (`POST /mcp`). `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed`.
4. **Tool execution**:
   - `get_memory_policy` returns the versioned policy, contract, and `enabled` flag from `server/src/memory-policy.ts` without D1, Workers AI, or Vectorize access; it is registered for both member and admin roles. When `MEMORY_POLICY_ENABLED` is false, the response has the same `policyId`, `contract`, `version`, and `policy` with `enabled: false`.
   - Graph write tools (`create_entities`, `add_observations`, `delete_entities`, `delete_observations`, `import_memory`) commit atomically to D1 and schedule one bounded vector sync batch in `ctx.waitUntil()`.
   - `search_memory` runs FTS5 keyword search and/or Workers AI + Vectorize semantic search, verifying every semantic hit against D1.
   - `index_status` and `sync_index` are registered only when `role === "admin"`.
5. **Scheduled maintenance**: `scheduled()` runs on the Cron Trigger (`*/5 * * * *`). When semantic search is enabled, it runs `reconcileVectorState()` (bounded) followed by `processVectorSync()` (bounded deletes, tombstones, and upserts).

## Transport and Hosting Constraints

- **Stateless MCP**: No Durable Objects, KV, R2, or Queues. Each request is independent.
- **Host/Origin validation**: The Agents SDK handler allows `localhost` and `*.workers.dev` by default. Using a custom domain requires adding `allowedHostnames` to `createMcpHandler` in `server/src/index.ts`.
- **Optional semantic layer**: Removing the `ai`, `vectorize`, and `triggers` blocks (or setting `SEMANTIC_SEARCH_ENABLED="false"`) leaves a working keyword-only server on D1 + FTS5.
- **Policy opt-out**: Setting `MEMORY_POLICY_ENABLED="false"` makes `get_memory_policy` return `enabled: false` without changing the bootstrap; clients following the policy skip BuffyMind memory operations, do not retry, and do not automatically substitute another memory server. This is not an authorization boundary.

## Security Boundaries

- **Least privilege**: AI agents use `MCP_TOKEN` and cannot see or invoke `index_status`, `sync_index`, or `GET /identity`.
- **Input and query safety**: All D1 queries use bound parameters. FTS5 query terms are quoted so user input cannot inject FTS operators. Zod schemas bound string lengths, array sizes, and scope values.
- **No application-level E2E encryption**: Memory text is stored in plaintext in D1. Vectorize stores only embeddings and minimal metadata (`observationId`, `scope`, `model`, `contentHash`), never observation text. Self-hosting does not guarantee privacy or prevent a user or client from storing sensitive data; never store secrets in memory.
- **No sensitive logs**: `observability` is disabled in `wrangler.jsonc.example`. Queue errors are sanitized and truncated; `index_status` returns counts and timestamps only.

See [Design decisions](design-decisions.md), [Data model](data-model.md), [Hybrid search architecture](hybrid-search.md), [MCP tools](../reference/mcp-tools.md), and [Configuration](../reference/configuration.md).
