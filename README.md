<div align="center">
  <p><strong>English</strong> | <a href="README.it.md">Italiano</a></p>
  <img src="assets/mascot.webp" alt="BuffyMind mascot" width="192" />
  <h1>BuffyMind</h1>
  <p>Self-hosted persistent memory for AI assistants via MCP.</p>
  <p>
    <a href="https://github.com/Niketion/buffymind/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/Niketion/buffymind/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
    <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-24583D?style=flat-square" />
    <img alt="Version 1.2.0" src="https://img.shields.io/badge/version-1.2.0-24583D?style=flat-square" />
    <img alt="Node.js 22.19+" src="https://img.shields.io/badge/Node.js-%3E%3D22.19-24583D?style=flat-square&amp;logo=node.js&amp;logoColor=white" />
  </p>
  <p>
    <a href="docs/GETTING_STARTED.md">Getting Started</a> |
    <a href="#how-it-works">How It Works</a> |
    <a href="#installation">Installation</a> |
    <a href="#install-with-an-ai-agent">AI Agent Prompts</a> |
    <a href="#documentation">Documentation</a>
  </p>
</div>

## What is BuffyMind?

BuffyMind is a self-hosted remote MCP server that runs on Cloudflare Workers. It stores a scoped knowledge graph in Cloudflare D1, supports full-text keyword search (FTS5) and optional hybrid semantic search (Workers AI BGE-M3 + Cloudflare Vectorize), and connects to Freebuff or any MCP Streamable HTTP client.

You deploy it in your own Cloudflare account. BuffyMind is an independent open-source project and is not an official Freebuff product.

[![BuffyMind saves a PostgreSQL preference from a chat on a laptop and recalls it in a new chat on a desktop.](assets/chat-example.png)](assets/chat-example.png)

## Why BuffyMind?

Every new AI chat starts from a blank slate. You end up repeating your coding preferences, tech stack, architecture decisions, and work context over and over.

BuffyMind keeps durable facts in a private database you control and separates them into three scopes:

| Scope | Typical content |
| --- | --- |
| `personal` | Preferences, habits, communication style, personal goals (default for writes and exports). |
| `professional` | Role, skills, work context, colleagues, clients. |
| `project` | Architecture decisions, stack choices, project status. |

Read tools (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`) search across all scopes when `scope` is omitted.

## How it works

```mermaid
flowchart LR
    Chat["Freebuff chat"] --> BS["Imported bootstrap / optional skill"]
    BS -->|"get_memory_policy once"| Worker["Cloudflare Worker (/mcp, /identity)"]
    BS -->|"memory tools only when valid + enabled"| Engine
    subgraph Worker
        Policy["Dynamic memory policy (policyId, contract, version, enabled)"]
        Engine["Memory engine (tools + hybrid retrieval)"]
    end
    BS --> Policy
    Worker --> D1[("Cloudflare D1 (source of truth)")]
    Engine --> D1
    Engine --> AI["Workers AI (@cf/baai/bge-m3)"]
    Engine --> V[("Cloudflare Vectorize (1024d cosine)")]
    D1 --> FTS["FTS5 keyword index"]
    D1 --> Q["Vector outbox, delete queue, tombstones"]
    Q -->|"waitUntil + Cron (*/5 * * * * )"| AI
    Q --> V
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1,Policy,Engine service
```

- **Cloudflare D1 is the source of truth.** Entities, observations, relations, the FTS5 keyword index, and vector sync queues live in D1. Writes commit directly to D1 without waiting on Vectorize.
- **Hybrid search with automatic fallback.** `search_memory` runs D1 FTS5/BM25 and Vectorize cosine similarity (`@cf/baai/bge-m3`, `SEMANTIC_MIN_SCORE=0.50`) in parallel, verifies every vector hit against D1, filters noisy single-term keyword matches on multi-token queries, and merges results with Reciprocal Rank Fusion (`k=60`). If semantic bindings are absent or unavailable, it falls back to keyword search (`fallback: true`).
- **Asynchronous vector indexing.** Writes schedule a bounded sync batch in `ctx.waitUntil()`, and a 5-minute Cron Trigger reconciles pending rows and tombstones. Keyword hits are immediate; Vectorize visibility typically takes 90 to 180 seconds.
- **Stable bootstrap, server-managed policy.** You import a tiny Cursor rule (`~/.cursor/rules/buffymind.mdc`) once into Freebuff (Cursor does not need to be installed). On each new chat, it calls `get_memory_policy` once to load the current rules from your Worker. Policy updates never require reimporting the rule.
- **Role-separated authentication.** `MCP_TOKEN` grants Freebuff access to the 13 ordinary tools (12 memory tools plus `get_memory_policy`). `MCP_ADMIN_TOKEN` is for CLI administration only (`index_status`, `sync_index`, `GET /identity`).

## Installation

### New to Cloudflare or MCP?

Follow the step-by-step **[Getting Started Guide](docs/GETTING_STARTED.md)**. It walks through every step from installing Git and Node.js to verifying memory recall in Freebuff, with Windows PowerShell and macOS/Linux commands.

### Quick start for experienced developers

Requirements: Git, Node.js `>= 22.19.0` (24 LTS recommended), npm, a Cloudflare Free account, and Freebuff.

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server
npm ci
npx wrangler login
npx wrangler d1 create buffymind-db
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
cp wrangler.jsonc.example wrangler.jsonc   # PowerShell: Copy-Item wrangler.jsonc.example wrangler.jsonc
```

Paste your D1 `database_id` into `server/wrangler.jsonc` (remove `ai`, `vectorize`, and `triggers` if you want keyword-only search). Then migrate, test, deploy, and set secrets:

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck:all
npm test
npm run test:workers
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Next, connect Freebuff:

1. Register a Custom MCP named `personal-memory` at `https://<your-worker>.workers.dev/mcp` with header `Authorization: Bearer <MCP_TOKEN>` ([example config](freebuff/mcp.example.json)).
2. From the repository root, create the local bootstrap rule:

```bash
cd ..
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

3. Import it once in Freebuff: **Settings > Import setup > Import again (if shown) > Scan again > Cursor > buffymind.mdc (Instructions) > Import**.

To connect another computer to an existing instance, see [Connect a Second Device](docs/guides/second-device.md).

## Install with an AI agent

If you prefer guided help from Freebuff or another coding agent, copy the prompt below the separator in **[prompts/DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md)** into a new chat. Never paste tokens or secrets into chat.

| Prompt | Purpose |
| --- | --- |
| [DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md) | Provision a new Worker, D1 database, Vectorize index, secrets, and Freebuff setup from scratch. |
| [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md) | Connect another computer to an existing BuffyMind instance. |
| [IMPORT_EXISTING_MEMORY.md](prompts/IMPORT_EXISTING_MEMORY.md) | Back up a scope, merge a JSONL graph, and sync vectors. |
| [RECOVERY.md](prompts/RECOVERY.md) | Diagnose and recover from lost tokens, Worker, D1, Vectorize, or Freebuff config. |

See [prompts/INDEX.md](prompts/INDEX.md) for usage instructions and safety rules.

## Documentation

Full index: **[docs/INDEX.md](docs/INDEX.md)**

| Area | Documents |
| --- | --- |
| Getting Started | [Getting Started Guide](docs/GETTING_STARTED.md), [Ready-to-Use Prompts](prompts/INDEX.md) |
| User Guides | [Daily Use](docs/guides/daily-use.md), [Bootstrap & Lifecycle](docs/guides/bootstrap-and-lifecycle.md), [Second Device](docs/guides/second-device.md), [Import & Export](docs/guides/import-and-export.md), [Update & Rollback](docs/guides/update-and-rollback.md), [Hybrid Search Ops](docs/guides/hybrid-search-operations.md), [Disaster Recovery](docs/guides/disaster-recovery.md), [Uninstall](docs/guides/uninstall.md), [Troubleshooting](docs/troubleshooting/TROUBLESHOOTING.md) |
| Technical Docs | [Architecture Overview](docs/architecture/overview.md), [Data Model](docs/architecture/data-model.md), [Hybrid Search Architecture](docs/architecture/hybrid-search.md), [Design Decisions](docs/architecture/design-decisions.md), [MCP Tools Reference](docs/reference/mcp-tools.md), [Configuration Reference](docs/reference/configuration.md), [JSONL Format](docs/reference/jsonl-format.md) |
| Examples & Release | [Sample JSONL](examples/memory.example.jsonl), [Example Config](examples/configuration.example.json), [Changelog](CHANGELOG.md), [Security Policy](SECURITY.md), [Contributing](CONTRIBUTING.md), [v1.2.0 Validation Report](docs/releases/v1.2.0-validation.md) |

## Known limitations and security

- **Cloudflare Free plan quotas:** BuffyMind uses only Workers, D1, Workers AI, Vectorize, and 1 Cron Trigger (no Durable Objects, KV, R2, or Queues). Check current Cloudflare Free plan limits before heavy use.
- **Probabilistic agent behavior:** AI assistants do not follow instructions deterministically. In pre-release validation on a single Windows machine, automatic policy activation succeeded in 11 of 13 chats (2 skips caused by legacy account instructions), retrieval in 4 of 4 trials, and persistence/updates in 5 of 6 trials. Cross-device behavior was not verified in validation. See the [v1.2.0 validation report](docs/releases/v1.2.0-validation.md).
- **Local benchmark uses simulated embeddings:** `cd server && npm run benchmark` runs against a deterministic simulated embedding provider (not BGE-M3) on 50 synthetic observations and 162 queries (62 calibration, 100 evaluation) to verify code behavior. No new real Cloudflare staging benchmark was run for v1.2.0. See [Hybrid Search Architecture](docs/architecture/hybrid-search.md#benchmark-calibration-corrected-in-120).
- **Plaintext storage in D1:** Memory text is stored in plaintext in D1 (no application-level end-to-end encryption). Vectorize stores only embeddings and minimal metadata, never raw text. Never store passwords, API keys, or secrets in memory.
- **Behavioral opt-out vs access control:** Setting `MEMORY_POLICY_ENABLED="false"` tells compliant clients to skip memory operations without reimporting the bootstrap, but it is not a server-side authorization boundary. For access control, disable/remove the connector, rotate or delete `MCP_TOKEN`, or remove the Worker. See [SECURITY.md](SECURITY.md).

## Contributing and License

Open an [issue](https://github.com/Niketion/buffymind/issues) or pull request using synthetic data only. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under the [MIT License](LICENSE).
