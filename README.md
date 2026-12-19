<div align="center">
  <p><strong>English</strong> | <a href="README.it.md">Italiano</a></p>
  <img src="assets/mascot.webp" alt="BuffyMind mascot" width="192" />
  <h1>BuffyMind</h1>
  <p><strong>Self-hosted persistent memory for AI assistants via MCP.</strong></p>
  <p>
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-24583D?style=flat-square&amp;logo=typescript&amp;logoColor=white" />
    <img alt="MCP" src="https://img.shields.io/badge/MCP-24583D?style=flat-square&amp;logo=modelcontextprotocol&amp;logoColor=white" />
    <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare_Workers-24583D?style=flat-square&amp;logo=cloudflareworkers&amp;logoColor=white" />
    <img alt="D1" src="https://img.shields.io/badge/D1-24583D?style=flat-square" />
    <img alt="Vectorize" src="https://img.shields.io/badge/Vectorize-24583D?style=flat-square" />
  </p>
  <p>
    <a href="#quick-start">Quick Start</a> |
    <a href="#architecture">Architecture</a> |
    <a href="#mcp-tools">MCP Tools</a> |
    <a href="#documentation">Documentation</a> |
    <a href="#ready-to-use-prompts">Prompts</a>
  </p>
</div>

BuffyMind is a remote MCP server on Cloudflare Workers that stores a scoped knowledge graph (entities, observations, relations) in Cloudflare D1 and retrieves observations with hybrid search (D1 FTS5/BM25 + Workers AI BGE-M3 + Vectorize). You deploy it in your own Cloudflare account and connect Freebuff (or any MCP Streamable HTTP client) from multiple devices.

[![BuffyMind saves a PostgreSQL preference from a chat on a laptop and recalls it in a new chat on a desktop.](assets/chat-example.png)](assets/chat-example.png)

## Architecture

```mermaid
flowchart LR
    Clients["Freebuff / MCP clients"] -->|"HTTPS + Bearer"| Worker["Cloudflare Worker (/mcp, /identity)"]
    Worker --> D1[("Cloudflare D1 (source of truth)")]
    Worker --> AI["Workers AI (@cf/baai/bge-m3)"]
    Worker --> V[("Cloudflare Vectorize (1024d cosine)")]
    D1 --> FTS["FTS5 keyword index"]
    D1 --> Q["Vector outbox, delete queue, tombstones"]
    Q -->|"waitUntil + Cron (*/5 * * * *)"| AI
    Q --> V
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1 service
```

- **D1 is the source of truth.** Entities, observations, relations, FTS5 index, and vector sync queues live in D1 (migrations `0001` to `0006`). Memory writes commit directly to D1 and never block on Vectorize.
- **Hybrid search with keyword gating.** `search_memory` (default `mode: "hybrid"`) runs D1 FTS5/BM25 and Vectorize cosine similarity (`@cf/baai/bge-m3`, `SEMANTIC_MIN_SCORE=0.50`) in parallel, verifies every vector candidate against D1 (`model`, `dimensions`, `schema_version`, SHA-256 `contentHash`), filters noisy single-term keyword hits on multi-token queries (requiring at least 2 matched terms or 1 identifier token), and merges results with Reciprocal Rank Fusion (`k=60`).
- **Automatic fallback.** If `AI`/`VECTORIZE` bindings are absent, disabled (`SEMANTIC_SEARCH_ENABLED=false`), or unavailable, hybrid search falls back to FTS5 keyword search with `fallback: true`.
- **Async indexing and eventual consistency.** Writes schedule one bounded sync batch in `ctx.waitUntil`. A Cron Trigger (`*/5 * * * *`) reconciles orphans/incompatible vectors and drains pending, retrying, and tombstone rows. Vectorize has an observed visibility lag of 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`).
- **Role-separated auth.** `MCP_TOKEN` grants access to the 13 ordinary tools on `/mcp` (12 memory tools plus `get_memory_policy`). `MCP_ADMIN_TOKEN` exposes `index_status`, `sync_index`, and `GET /identity` in addition to those tools.

See [Architecture overview](docs/architecture/overview.md), [Hybrid search architecture](docs/architecture/hybrid-search.md), and [Data model](docs/architecture/data-model.md).

## Memory Scopes

| Scope | Typical content |
| --- | --- |
| `personal` | Preferences, habits, personal context. Default for writes and JSONL transfers. |
| `professional` | Roles, skills, work context. |
| `project` | Architecture decisions, stack choices, project status. |

Read tools (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`) search all scopes when `scope` is omitted.

## Quick Start

Requirements: Git, Node.js `>= 22.19.0` (24 LTS recommended), npm, a Cloudflare account, and a Freebuff account. See [prerequisites](docs/guides/01-prerequisites.md).

### 1. Deploy a new instance

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server
npm ci
npx wrangler login
npx wrangler d1 create buffymind-db
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
cp wrangler.jsonc.example wrangler.jsonc
```

On PowerShell, use `Copy-Item wrangler.jsonc.example wrangler.jsonc`. Set `d1_databases[0].database_id` in `server/wrangler.jsonc` to the ID returned by Wrangler. Remove the `ai`, `vectorize`, and `triggers` blocks if you only want keyword search.

Apply migrations (`0001` to `0006`), verify, deploy, and set secrets:

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck:all
npm test
npm run test:workers
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Generate random tokens of at least 32 bytes and store them in your password manager. Verify the deployed instance with the admin token:

```bash
curl -H "Authorization: Bearer <MCP_ADMIN_TOKEN>" https://<your-worker>.workers.dev/identity
```

### 2. Connect Freebuff

BuffyMind is an independent open-source project and not an official Freebuff product.

1. Register a remote Custom MCP named `personal-memory` pointing to `https://<your-worker>.workers.dev/mcp` with `Authorization: Bearer <MCP_TOKEN>` ([guide 08](docs/guides/08-freebuff-custom-mcp.md), [mcp.example.json](freebuff/mcp.example.json)). Verify that `get_memory_policy` appears in its tool list.
2. Create the dedicated Cursor bootstrap rule from the repository root:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

The script creates only `~/.cursor/rules/buffymind.mdc` with `alwaysApply: true`, is idempotent, never overwrites unrelated rules, and supports `remove` for safe local cleanup ([guide 10](docs/guides/10-bootstrap-instructions.md), [freebuff/buffymind.mdc](freebuff/buffymind.mdc)).

3. Import it once through the official Freebuff interface: **Settings → Import setup → Import again (if shown) → Scan again → Cursor → buffymind.mdc (Instructions) → Import**. Use only the official user-facing flow; never call private Freebuff APIs. If Freebuff reports a conflict or already imported, keep the existing import; do not rename the file or create a duplicate source to bypass the conflict.
4. Optionally install the `personal-memory` account skill from [freebuff/skills/personal-memory/SKILL.md](freebuff/skills/personal-memory/SKILL.md) ([guide 09](docs/guides/09-personal-memory-skill.md)). It is not required when the bootstrap rule is imported.

The rule first checks that the `personal-memory` connector is available and enabled. It then calls `get_memory_policy` once and follows the current server policy. If the connector is unavailable, `get_memory_policy` is missing or fails, or the policy returns `enabled: false`, the assistant skips all BuffyMind memory operations, continues normally, does not retry, and does not use other memory servers. Policy updates and deactivation are served by `get_memory_policy` and do not require reimporting the bootstrap. Add `MEMORY_POLICY_ENABLED="true"` (default) to `server/wrangler.jsonc`; set it to `"false"` to deactivate memory without reimporting.

### 3. Connect another device

Sign in to Freebuff with the same account and verify that the `personal-memory` MCP connector is enabled and the Cursor bootstrap rule is imported. If the bootstrap is not active on the new machine, run `node scripts/setup-bootstrap.mjs apply` and complete the one-time official import; keep an existing import if Freebuff reports a conflict. Do not create a second Worker or D1 database. See [guide 12](docs/guides/12-second-device.md) or [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md).

## Fresh Installation, Legacy Migration, Deactivation, Uninstall, and Reactivation

- **Fresh installation:** Follow Quick Start above. Fresh installations do not need legacy migration.
- **Legacy migration (existing installations only):** If your account has older BuffyMind account instructions or an outdated `personal-memory` skill, back up the current instructions privately and migrate through the official Freebuff interface. Never use private Freebuff APIs from this repository. See [Guide 10](docs/guides/10-bootstrap-instructions.md#legacy-migration-existing-installations-only) and [Guide 09](docs/guides/09-personal-memory-skill.md#legacy-migration-existing-installations-only).
- **Temporary deactivation:** Disable or remove the `personal-memory` connector in Freebuff, disable the optional skill, or set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy. D1 data stays untouched. Imported account instructions may remain but are functionally inactive.
- **Functional uninstall:** Disable or remove the `personal-memory` connector and optional skill in the official Freebuff interface, then run `node scripts/setup-bootstrap.mjs remove` to delete only the managed `~/.cursor/rules/buffymind.mdc`. Preserve D1 data and Cloudflare resources by default. Imported account instructions may remain but become functionally inactive. See [Guide 18](docs/guides/18-uninstall.md).
- **Reactivation:** Enable the connector and optional skill, then set `MEMORY_POLICY_ENABLED="true"` or remove the variable and redeploy. No bootstrap reimport is needed. If account instructions were removed through Freebuff support, import the rule again through the official UI.

## Ready-to-use Prompts

Copy the prompt body below the separator into a new Freebuff chat. Never paste tokens or secrets into the chat. See [prompts/INDEX.md](prompts/INDEX.md).

| Prompt | Purpose |
| --- | --- |
| [DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md) | Provision D1, Vectorize, Worker, secrets, and Freebuff integration from scratch. |
| [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md) | Connect another machine to an existing BuffyMind instance. |
| [IMPORT_EXISTING_MEMORY.md](prompts/IMPORT_EXISTING_MEMORY.md) | Back up the target scope, merge a JSONL graph, and sync vectors. |
| [RECOVERY.md](prompts/RECOVERY.md) | Recover from a lost token, Worker, D1 database, Vectorize index, or Freebuff config. |

## MCP Tools

| Category | Tools |
| --- | --- |
| Policy | `get_memory_policy` (read-only versioned policy with `enabled` flag; current version `1.1.0`; no D1/AI/Vectorize required) |
| Search | `search_memory` (`hybrid` default, `semantic`, `keyword`; limit 1..20, default 5) |
| Graph read | `search_nodes`, `open_nodes`, `read_graph` |
| Graph write | `create_entities`, `add_observations`, `create_relations` |
| Graph delete | `delete_observations`, `delete_relations`, `delete_entities` |
| Transfer | `export_memory`, `import_memory` (`merge` default, `replace`) |
| Admin only | `index_status`, `sync_index` (hidden from `MCP_TOKEN`; requires `MCP_ADMIN_TOKEN`) |

Full schemas, limits, and response shapes: [docs/reference/mcp-tools.md](docs/reference/mcp-tools.md).

## Examples

- Sample JSONL graph: [examples/memory.example.jsonl](examples/memory.example.jsonl)
- Example configuration summary: [examples/configuration.example.json](examples/configuration.example.json)
- Daily usage patterns: [docs/guides/11-daily-use.md](docs/guides/11-daily-use.md)

## Hosting Limits and Security

BuffyMind runs on Cloudflare Workers, D1, Workers AI, Vectorize, and Cron Triggers with no Durable Objects, KV, R2, or Queues. On the Cloudflare Free plan, check current quotas for [Workers](https://developers.cloudflare.com/workers/platform/limits/) (100k req/day, 10 ms CPU/run, 5 Cron Triggers/account), [D1](https://developers.cloudflare.com/d1/platform/pricing/) (5M reads/day, 100k writes/day, 5 GB), [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) (10k Neurons/day shared; BGE-M3 is 1,075 Neurons/1M tokens), and [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) (5M stored vector dimensions/month, roughly 4,882 vectors at 1024 dims).

Security boundaries:
- `/mcp` requires HTTPS and `Authorization: Bearer <MCP_TOKEN>` (SHA-256 constant-time check). `/identity`, `index_status`, and `sync_index` require `MCP_ADMIN_TOKEN` (unless `ADMIN_TOOLS_ENABLED="true"` is set).
- Data is stored in D1 in plaintext (no application-level E2E encryption). Vectorize stores embeddings and minimal metadata (`observationId`, `scope`, `model`, `contentHash`), never raw observation text. Worker observability logs are disabled by default.
- Do not store passwords, API keys, or secrets in memory.

## Documentation

| Topic | Links |
| --- | --- |
| Full index | [docs/INDEX.md](docs/INDEX.md) |
| Architecture | [Overview](docs/architecture/overview.md), [Hybrid search](docs/architecture/hybrid-search.md), [Data model](docs/architecture/data-model.md) |
| Reference | [Configuration](docs/reference/configuration.md), [MCP tools](docs/reference/mcp-tools.md), [JSONL format](docs/reference/jsonl-format.md) |
| Operations | [Bootstrap and lifecycle](docs/guides/10-bootstrap-instructions.md), [Hybrid search ops & tuning](docs/guides/19-hybrid-search.md), [Import](docs/guides/13-import-memory.md), [Export](docs/guides/14-export-backup.md), [Disaster recovery](docs/guides/16-disaster-recovery.md), [Uninstall and remove](docs/guides/18-uninstall.md) |
| Troubleshooting | [docs/troubleshooting/TROUBLESHOOTING.md](docs/troubleshooting/TROUBLESHOOTING.md) |
| Historical PoC archive | [docs/discovery/INDEX.md](docs/discovery/INDEX.md) |

## Contributing and License

Open an [issue](https://github.com/Niketion/buffymind/issues) or pull request using synthetic data only. Licensed under the [MIT License](LICENSE).
