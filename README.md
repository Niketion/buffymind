<div align="center">
  <p><strong>English</strong> | <a href="README.it.md">Italiano</a></p>
  <img src="assets/mascot.webp" alt="BuffyMind mascot" width="192" />
  <h1>BuffyMind</h1>
  <p><strong>Self-hosted persistent memory for AI assistants via MCP.</strong></p>
  <p>
    <a href="https://github.com/Niketion/buffymind/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/Niketion/buffymind/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
    <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-24583D?style=flat-square" />
    <img alt="Version 1.2.0" src="https://img.shields.io/badge/version-1.2.0-24583D?style=flat-square" />
    <img alt="Node.js 22.19+" src="https://img.shields.io/badge/Node.js-%3E%3D22.19-24583D?style=flat-square&amp;logo=node.js&amp;logoColor=white" />
  </p>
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
    <a href="#benchmark-summary">Benchmark</a> |
    <a href="#mcp-tools">MCP Tools</a> |
    <a href="#documentation">Documentation</a> |
    <a href="#ready-to-use-prompts">Prompts</a>
  </p>
</div>

BuffyMind gives AI assistants durable memory across conversations for preferences, work context, and project decisions. It is a self-hosted remote MCP server on Cloudflare Workers: a scoped knowledge graph in Cloudflare D1 with D1 FTS5 keyword search and optional Workers AI BGE-M3 + Vectorize hybrid retrieval. Deploy it in your own Cloudflare account and connect Freebuff or any MCP Streamable HTTP client. It is an independent open-source project, not an official Freebuff product.

[![BuffyMind saves a PostgreSQL preference from a chat on a laptop and recalls it in a new chat on a desktop.](assets/chat-example.png)](assets/chat-example.png)

## Architecture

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

- **Stable bootstrap, dynamic policy.** The minimal imported Cursor rule and optional `personal-memory` skill call `get_memory_policy` once per conversation (reusing the result when both are present). They follow the returned policy only when the response has `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, non-empty `policy` and `version`, and `enabled: true`. Malformed, incomplete, incompatible, or disabled responses skip BuffyMind memory operations gracefully without retrying and without automatically substituting another memory server; unrelated MCP integrations and explicit user requests remain allowed. Policy changes do not require reimporting the bootstrap.
- **D1 is the source of truth.** Entities, observations, relations, FTS5 index, and vector sync queues live in D1 (migrations `0001` to `0006`). Memory writes commit directly to D1 and never block on Vectorize.
- **Hybrid search with keyword gating.** `search_memory` (default `mode: "hybrid"`) runs D1 FTS5/BM25 and Vectorize cosine similarity (`@cf/baai/bge-m3`, `SEMANTIC_MIN_SCORE=0.50`) in parallel, verifies every vector candidate against D1 (`model`, `dimensions`, `schema_version`, SHA-256 `contentHash`), filters noisy single-term keyword hits on multi-token queries (requiring at least 2 matched terms or 1 identifier token), and merges results with Reciprocal Rank Fusion (`k=60`).
- **Automatic fallback.** If `AI`/`VECTORIZE` bindings are absent, disabled (`SEMANTIC_SEARCH_ENABLED=false`), or unavailable, hybrid search falls back to FTS5 keyword search with `fallback: true`.
- **Async indexing and eventual consistency.** Writes schedule one bounded sync batch in `ctx.waitUntil`. A Cron Trigger (`*/5 * * * *`) reconciles orphans/incompatible vectors and drains pending, retrying, and tombstone rows. Vectorize has an observed visibility lag of 90 to 180 seconds (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`).
- **Role-separated auth.** `MCP_TOKEN` grants access to the 13 ordinary tools on `/mcp` (12 memory tools plus `get_memory_policy`). `MCP_ADMIN_TOKEN` exposes `index_status`, `sync_index`, and `GET /identity` in addition to those tools.

See [Architecture overview](docs/architecture/overview.md), [Design decisions](docs/architecture/design-decisions.md), [Hybrid search architecture](docs/architecture/hybrid-search.md), and [Data model](docs/architecture/data-model.md).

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

1. Register a remote Custom MCP named `personal-memory` pointing to `https://<your-worker>.workers.dev/mcp` with `Authorization: Bearer <MCP_TOKEN>` ([guide 08](docs/guides/08-freebuff-custom-mcp.md), [mcp.example.json](freebuff/mcp.example.json)). Verify that `get_memory_policy` appears in its tool list.
2. Create the dedicated Cursor bootstrap rule from the repository root:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

The script creates only `~/.cursor/rules/buffymind.mdc` with `alwaysApply: true`, is idempotent, never overwrites unrelated rules, refuses symlinks/junctions/unsafe paths, and supports `remove` for safe local cleanup ([guide 10](docs/guides/10-bootstrap-instructions.md), [freebuff/buffymind.mdc](freebuff/buffymind.mdc)).

3. Import it once through the official Freebuff interface: **Settings → Import setup → Import again (if shown) → Scan again → Cursor → buffymind.mdc (Instructions) → Import**. Use only the official user-facing flow; never call private Freebuff APIs. If Freebuff reports a conflict or already imported, keep the existing import; do not rename the file or create a duplicate source to bypass the conflict.
4. Optionally install the `personal-memory` account skill from [freebuff/skills/personal-memory/SKILL.md](freebuff/skills/personal-memory/SKILL.md) ([guide 09](docs/guides/09-personal-memory-skill.md)). It is not required when the bootstrap rule is imported. Disabling this optional skill alone does not deactivate an imported bootstrap.

The rule checks that the `personal-memory` connector is available and enabled, calls `get_memory_policy` once, validates `policyId`, `contract`, non-empty policy/version, and `enabled: true`, then follows the current server policy. Policy updates do not require reimporting the bootstrap. `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` makes `get_memory_policy` return `enabled: false` without reimporting, but it is a **behavioral opt-out, not a server-side authorization boundary**: memory tools and stored data remain reachable with a valid `MCP_TOKEN`. For access control, disable/remove the connector, rotate tokens, or remove/restrict the Worker.

### 3. Connect another device

Sign in to Freebuff with the same account and verify that the `personal-memory` MCP connector is enabled and the Cursor bootstrap rule is imported. If the bootstrap is not active on the new machine, run `node scripts/setup-bootstrap.mjs apply` and complete the one-time official import; keep an existing import if Freebuff reports a conflict. Cross-device behavior was not verified in validation; test each device. See [guide 12](docs/guides/12-second-device.md) or [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md).

## Fresh Installation, Legacy Migration, Deactivation, Uninstall, and Reactivation

- **Fresh installation:** Follow Quick Start above. Fresh installations do not need legacy migration.
- **Legacy migration (existing installations only):** If your account has older BuffyMind account instructions or an outdated `personal-memory` skill, back up the current instructions privately and migrate through the official Freebuff interface. Never use private Freebuff APIs from this repository. Existing imported bootstrap instructions remain compatible with current Workers (the response only adds fields), but older imports lack the newest contract-validation and duplicate-call safeguards until updated through the official UI. See [Guide 10](docs/guides/10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only) and [Guide 09](docs/guides/09-personal-memory-skill.md#legacy-migration-existing-installations-only).
- **Temporary deactivation:** Disable or remove the `personal-memory` connector in Freebuff and/or set `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` and redeploy. Disabling the optional skill alone does not deactivate an imported bootstrap. D1 data stays untouched. Imported account instructions may remain but are functionally inactive.
- **Functional uninstall:** Disable or remove the `personal-memory` connector and optional skill in the official Freebuff interface, then run `node scripts/setup-bootstrap.mjs remove` to delete only the regular managed `~/.cursor/rules/buffymind.mdc`. Preserve D1 data and Cloudflare resources by default. Imported account instructions may remain but become functionally inactive. See [Guide 18](docs/guides/18-uninstall.md).
- **Reactivation:** Enable the connector and optional skill, then set `MEMORY_POLICY_ENABLED="true"` or remove the variable and redeploy. No bootstrap reimport is needed. If account instructions were removed through Freebuff support, import the rule again through the official UI.

## Benchmark Summary

The local benchmark is fully reproducible with synthetic data and a deterministic **simulated embedding provider** (NOT BGE-M3):

```bash
cd server && npm run benchmark
```

Dataset: **50 observations, 162 queries — 62 calibration and 100 evaluation** (disjoint splits; thresholds tuned only on calibration). Evaluation split at `SEMANTIC_MIN_SCORE=0.35`:

| Mode | P@5 | R@5 | MRR | NDCG@5 | FPR | Scope violations |
| --- | --- | --- | --- | --- | --- | --- |
| keyword | 0.174 | 0.837 | 0.789 | 0.799 | 0.071 | 0 |
| semantic | 0.149 | 0.709 | 0.606 | 0.631 | 0.857 | 0 |
| hybrid | 0.174 | 0.837 | 0.785 | 0.796 | 0.857 | 0 |

These numbers validate code behavior only, not real embedding-model quality. The staging benchmark recalculates each candidate threshold correctly: semantic candidates are filtered and re-ranked **before** Reciprocal Rank Fusion, valid keyword candidates are preserved, and ranking and metrics are recomputed from the recalculated results. Offline calibration estimates, simulated-provider results, and real Cloudflare staging measurements are reported separately. No new real staging benchmark was run for 1.2.0; a historical v1.1.0 run used an earlier 136-query dataset and the superseded filter-after-fusion method, so it is not comparable. See [Hybrid search architecture](docs/architecture/hybrid-search.md#benchmark-calibration-corrected-in-120) and [Guide 19](docs/guides/19-hybrid-search.md).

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
| Policy | `get_memory_policy` (read-only versioned policy with `policyId`, `contract`, `version`, `policy`, and `enabled`; current policy version `1.2.0`, contract `buffymind-memory-policy/v1`; no D1/AI/Vectorize required) |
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

## Hosting Limits, Known Limitations, and Security

BuffyMind runs on Cloudflare Workers, D1, Workers AI, Vectorize, and Cron Triggers with no Durable Objects, KV, R2, or Queues. On the Cloudflare Free plan, check current quotas for [Workers](https://developers.cloudflare.com/workers/platform/limits/) (100k req/day, 10 ms CPU/run, 5 Cron Triggers/account), [D1](https://developers.cloudflare.com/d1/platform/pricing/) (5M reads/day, 100k writes/day, 5 GB), [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) (10k Neurons/day shared; BGE-M3 is 1,075 Neurons/1M tokens), and [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) (5M stored vector dimensions/month, roughly 4,882 vectors at 1024 dims).

Known limitations:

- **Agent behavior is non-deterministic.** In pre-release Freebuff validation with the connector available, automatic policy activation succeeded in 11 of 13 chats (2 skips due to legacy account instructions), automatic retrieval in 4 of 4 trials, durable persistence/update in 5 of 6 trials, duplicate prevention in 1 of 1, and forbidden temporary/secret writes in 1 of 1 (0 writes). These small-sample results do not guarantee deterministic memory activation, retrieval, or persistence.
- **Legacy account instructions can interfere.** Existing accounts may still contain older BuffyMind account instructions that conflict with the current host and cause skips. Resolve them only through official Freebuff controls or support; this is an unresolved migration blocker for legacy accounts. Details in [Guide 10](docs/guides/10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only) and the [validation report](docs/releases/v1.2.0-validation.md).
- **Older imported bootstrap instructions** remain compatible but do not enforce the newest response-contract validation or duplicate-call reuse until updated through the official import flow; a conflict in the official UI must be kept rather than bypassed.
- **Cross-device use is not fully validated.** Validation ran on a single Windows machine with Freebuff Desktop; connector-unavailable/disabled and reactivation paths passed, but cross-device behavior was blocked and remains unverified.
- **Privacy and access limits.** D1 stores memory text in plaintext (no application-level E2E encryption). Vectorize stores embeddings and minimal metadata (`observationId`, `scope`, `model`, `contentHash`), never raw observation text. `MEMORY_POLICY_ENABLED=false` is a behavioral opt-out, not an authorization boundary. Disabling the optional skill alone does not deactivate an imported bootstrap. Never store passwords, API keys, or secrets in memory.

Security boundaries:
- `/mcp` requires HTTPS and `Authorization: Bearer <MCP_TOKEN>` (SHA-256 constant-time check). `/identity`, `index_status`, and `sync_index` require `MCP_ADMIN_TOKEN` (unless `ADMIN_TOOLS_ENABLED="true"` is set).
- Worker observability logs are disabled by default; see [SECURITY.md](SECURITY.md) for vulnerability reporting and deployment security notes.

## Documentation

| Topic | Links |
| --- | --- |
| Full index | [docs/INDEX.md](docs/INDEX.md) |
| Architecture | [Overview](docs/architecture/overview.md), [Design decisions](docs/architecture/design-decisions.md), [Hybrid search](docs/architecture/hybrid-search.md), [Data model](docs/architecture/data-model.md) |
| Reference | [Configuration](docs/reference/configuration.md), [MCP tools](docs/reference/mcp-tools.md), [JSONL format](docs/reference/jsonl-format.md) |
| Operations | [Bootstrap and lifecycle](docs/guides/10-bootstrap-instructions.md), [Hybrid search ops & tuning](docs/guides/19-hybrid-search.md), [Import](docs/guides/13-import-memory.md), [Export](docs/guides/14-export-backup.md), [Disaster recovery](docs/guides/16-disaster-recovery.md), [Uninstall and remove](docs/guides/18-uninstall.md) |
| Troubleshooting | [docs/troubleshooting/TROUBLESHOOTING.md](docs/troubleshooting/TROUBLESHOOTING.md) |
| Release and project | [Changelog](CHANGELOG.md), [Security policy](SECURITY.md), [Contributing](CONTRIBUTING.md), [Validation report](docs/releases/v1.2.0-validation.md), [Demo storyboard](docs/demo-storyboard.md) |

## Contributing and License

Open an [issue](https://github.com/Niketion/buffymind/issues) or pull request using synthetic data only. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under the [MIT License](LICENSE).
