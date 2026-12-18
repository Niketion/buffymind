<div align="center">
  <p><strong>🇬🇧 English</strong> · <a href="README.it.md">🇮🇹 Italiano</a></p>
  <img src="assets/mascot.webp" alt="BuffyMind mascot" width="192" />
  <h1>BuffyMind</h1>
  <p><strong>New chat. Same memory.</strong></p>
  <p><em>Self-hosted, persistent memory for AI assistants.</em></p>
  <p>
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-24583D?style=flat-square&amp;logo=typescript&amp;logoColor=white" />
    <img alt="MCP" src="https://img.shields.io/badge/MCP-24583D?style=flat-square&amp;logo=modelcontextprotocol&amp;logoColor=white" />
    <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare_Workers-24583D?style=flat-square&amp;logo=cloudflareworkers&amp;logoColor=white" />
    <img alt="D1" src="https://img.shields.io/badge/D1-24583D?style=flat-square" />
    <img alt="Self-hosted" src="https://img.shields.io/badge/Self--hosted-24583D?style=flat-square" />
  </p>
  <p>
    <a href="#quick-start">Getting Started</a> ·
    <a href="#documentation">Documentation</a> ·
    <a href="#examples">Examples</a> ·
    <a href="#ready-to-use-prompts">Ready-to-use Prompts</a>
  </p>
</div>

## What is BuffyMind?

New chats leave behind the details that make an assistant useful to you, from personal preferences and work context to decisions made on a project. BuffyMind gives new conversations access to those durable facts, even when you switch devices.

> BuffyMind — A self-hosted, persistent memory layer for AI assistants. Built for Freebuff, powered by MCP.

You deploy the memory server in your own Cloudflare account. Freebuff can retrieve relevant facts from the same knowledge graph and save new ones as you work.

## See it in action

[![BuffyMind saves a PostgreSQL preference from a chat on a laptop. In a new chat on a desktop, Freebuff recalls the preference and recommends PostgreSQL for a new API.](assets/chat-example.png)](assets/chat-example.png)

*Illustrative conversation with both devices connected to the same BuffyMind instance.*

### Examples

Try a [sample JSONL knowledge graph](examples/memory.example.jsonl) or see the [example configuration](examples/configuration.example.json). The [daily-use guide](docs/guides/11-daily-use.md) shows how to search, correct and remove facts.

## Key Features

<table>
  <tbody>
    <tr>
      <td width="50%" valign="top">
        <strong>Persistent memory across chats</strong>
        <p>Keep durable facts available after a conversation ends.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Automatic retrieval and storage</strong>
        <p>The Freebuff skill and Account Instructions guide the model to retrieve relevant memories with hybrid search and save new ones.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Cross-device access</strong>
        <p>Point each device to the same remote instance.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Self-hosted infrastructure</strong>
        <p>Deploy the MCP server and database in your own Cloudflare account.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Knowledge Graph</strong>
        <p>Organize facts as entities, observations and relations.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Three memory scopes</strong>
        <p>Keep personal preferences, professional context and project decisions distinct.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Deduplication</strong>
        <p>Skip duplicate observations and relations within a scope.</p>
      </td>
      <td width="50%" valign="top">
        <strong>JSONL import and export</strong>
        <p>Move or back up memory one scope at a time.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Bearer token authentication</strong>
        <p>Require a Worker secret to access the MCP endpoint.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Cloudflare Free Tier compatibility</strong>
        <p>Run on Workers and D1 within the Free plan quotas and terms.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Hybrid memory retrieval</strong>
        <p>Observation-level search: FTS5/BM25 keyword, Workers AI BGE-M3 + Vectorize semantic, and RRF fusion.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Graceful fallback</strong>
        <p>Hybrid search falls back to keyword results when Workers AI or Vectorize is unavailable.</p>
      </td>
    </tr>
  </tbody>
</table>

## Architecture

```mermaid
flowchart LR
    Devices["Laptop and desktop"] --> Freebuff["Freebuff"]
    Freebuff --> MCP["Remote MCP · HTTPS + Bearer"]
    MCP --> Worker["Cloudflare Worker · /mcp"]
    Worker --> D1[("Cloudflare D1 · source of truth")]
    Worker --> AI["Workers AI · BGE-M3 embeddings"]
    Worker --> V[("Cloudflare Vectorize")]
    D1 --> FTS["FTS5 · keyword index"]
    D1 --> SYNC["Vector sync queue · D1 triggers"]
    SYNC --> AI
    SYNC --> V
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1 service
```

Freebuff calls a stateless MCP Streamable HTTP endpoint. The TypeScript Worker checks the Bearer token and its role before passing the request to the MCP handler: the member token exposes ordinary memory tools, while a separate admin token exposes `index_status` and `sync_index`. Graph data stays in D1 through the `DB` binding; the optional hybrid engine adds an FTS5 keyword index in D1, Workers AI embeddings and a Vectorize index, with persistent sync queues in D1. Writes schedule a bounded background batch with `ctx.waitUntil`, and a Cron Trigger recovers pending, retrying and stale jobs without calling `sync_index` manually. See the [architecture reference](docs/architecture/overview.md) and [Hybrid Memory Retrieval Engine](docs/architecture/hybrid-search.md) for details.

<details>
<summary>Automatic memory cycle</summary>

```mermaid
flowchart TD
    Request["User request"] --> Search["Search relevant memory"]
    Search --> Reply["Answer with relevant context"]
    Reply --> Facts{"New durable facts?"}
    Facts -->|Yes| Dedup["Filter duplicates in the target scope"]
    Dedup --> Store["Persist new facts in D1"]
    Facts -->|No| Done["End turn"]
    Store --> Done
    classDef memory fill:#24583d,stroke:#74ae5a,color:#fff
    class Search,Store memory
```

Automatic recall and storage depend on the model’s behavior and the Freebuff account configuration. The policy asks the model to search when context is relevant and save durable facts after a meaningful exchange.

</details>

## Quick Start

### Deploy a new instance

Use this path when you need your own Worker and D1 database. You’ll need Git, Node.js 22.19+ (24 LTS recommended), npm, a Cloudflare account and a Freebuff account. See the [prerequisites](docs/guides/01-prerequisites.md).

Wrangler is required for deployment. If it’s missing, install it by running `npm ci` in `server/` as shown below. This installs the version pinned by BuffyMind alongside the other project dependencies. [Cloudflare’s Wrangler installation guide](https://developers.cloudflare.com/workers/wrangler/install-and-update/)

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server
npm ci
npx wrangler login
npx wrangler d1 create buffymind-db
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
cp wrangler.jsonc.example wrangler.jsonc
```

On PowerShell, use `Copy-Item wrangler.jsonc.example wrangler.jsonc`. Paste the ID returned by Wrangler into `d1_databases[0].database_id`. The example config includes the `AI` and `VECTORIZE` bindings for hybrid search; remove those blocks for keyword-only search (see the [hybrid search guide](docs/guides/19-hybrid-search.md)). If you already host an instance in this Cloudflare account, choose unused names for the new Worker, D1 database and Vectorize index. Use your chosen D1 name in the creation command, config and migration command. See the [D1 setup guide](docs/guides/04-d1-database.md).

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck
npm test
npm run test:workers
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Use random tokens of at least 32 bytes and keep them in your password manager. `MCP_TOKEN` is for Freebuff; `MCP_ADMIN_TOKEN` is only for CLI maintenance (`index-status`, `sync-index`). Complete [Freebuff Integration](#freebuff-integration) using the deployed Worker URL with `/mcp` appended. Existing installations: follow [guide 19](docs/guides/19-hybrid-search.md) to migrate, add bindings and backfill vectors.

### Connect an existing instance

1. Sign in to Freebuff on the new device with the same account.
2. Check that the `personal-memory` connector, skill and Account Instructions are active. If the connector is missing, register it with the existing Worker URL and token.
3. Use the [second-device guide](docs/guides/12-second-device.md) or the [new-device prompt](prompts/SETUP_NEW_DEVICE.md). This path reuses your Worker and D1 database.

## Ready-to-use Prompts

Open a prompt, copy the text below the separator and send it as the first message in a new Freebuff chat. Keep credentials out of the chat and follow the [prompt index](prompts/INDEX.md) for secure handling.

| Prompt | When to use it |
| --- | --- |
| [Deploy a new instance](prompts/DEPLOY_NEW_INSTANCE.md) | Set up a fresh Worker and D1 database and connect Freebuff. |
| [Set up a new device](prompts/SETUP_NEW_DEVICE.md) | Connect another computer to the same instance and memory. |
| [Import existing memory](prompts/IMPORT_EXISTING_MEMORY.md) | Back up the target scope and merge an existing JSONL graph into it. |
| [Recover BuffyMind](prompts/RECOVERY.md) | Diagnose or restore a lost token, Worker, database or Freebuff configuration. |

## Memory Scopes

| Scope | What belongs there |
| --- | --- |
| `personal` | Preferences, habits and personal goals. |
| `professional` | Roles, skills and work context. |
| `project` | Project decisions, technologies and status. |

Each scope contains entities with observations and relations between entities. Reads search across all scopes by default. Writes and JSONL transfers default to `personal`. See the [data model](docs/architecture/data-model.md) for scope and deduplication rules.

```mermaid
flowchart TD
    Graph["Knowledge Graph"] --> Personal["personal"]
    Graph --> Professional["professional"]
    Graph --> Project["project"]
    subgraph Example["Example inside the project scope"]
        App["Entity · API project"] -->|uses| DB["Entity · PostgreSQL"]
        App --> Note["Observation · Schema changes use migrations"]
    end
    Project --> App
    classDef brand fill:#24583d,stroke:#74ae5a,color:#fff
    class Graph,Personal,Professional,Project brand
```

## MCP Tools

| Task | Tools |
| --- | --- |
| Find relevant observations | `search_memory` (keyword, semantic, hybrid; default hybrid, limit 5) |
| Find entities and inspect | `search_nodes`, `open_nodes`, `read_graph` |
| Add facts and links | `create_entities`, `add_observations`, `create_relations` |
| Forget information | `delete_observations`, `delete_relations`, `delete_entities` |
| Move and back up memory | `export_memory`, `import_memory` |
| Maintain the semantic index (admin only) | `index_status`, `sync_index` — hidden from the ordinary token; use `MCP_ADMIN_TOKEN` from the CLI |

Index maintenance is not required for normal use: writes are indexed automatically and a Cron Trigger recovers pending work. See the [tool reference](docs/reference/mcp-tools.md) for input schemas, limits, defaults and results.

## Hosting & Costs

BuffyMind uses Workers and D1 on your Cloudflare account. It requires no Durable Objects, KV, R2 or Queues. Cloudflare Free Tier compatibility is subject to Cloudflare’s quotas and service terms.

| Service | Free plan allowance |
| --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 requests per day, 10 ms of CPU time per invocation or scheduled run, 50 subrequests, 5 Cron Triggers per account. |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 5 million rows read and 100,000 rows written per day, with 5 GB of total storage. |
| [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10,000 Neurons per day shared; BGE-M3 listed at 1,075 Neurons per 1M input tokens. |
| [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) | 5M stored vector dimensions and 30M queried vector dimensions per month, 100 indexes, 1,000 namespaces. At 1024 dimensions, storage allows about 4,882 vectors. |
| [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) | 5 per account, minimum interval 1 minute, UTC only; changes can take up to 15 minutes to propagate. |

The hybrid engine is optional: without the `AI` and `VECTORIZE` bindings, keyword search works on FTS5 and hybrid search falls back to keyword. The default Cron Trigger (`*/5 * * * *`) drains pending/retrying vector work; the trigger is not needed for keyword-only use. D1 is the source of truth, Vectorize is eventually consistent, and `sync_index` is admin-only. See [performance and Free Tier](docs/architecture/hybrid-search.md#performance-and-free-tier) and the [staging validation procedure](docs/architecture/hybrid-search.md#staging-validation-procedure-pending-authorization).

## Security & Privacy

- The MCP endpoint requires HTTPS and `Authorization: Bearer <MCP_TOKEN>`. Keep tokens in Cloudflare Secrets and your password manager. The Worker returns `401` if authentication fails or the secret is unset. `MCP_ADMIN_TOKEN` is a separate admin secret for maintenance tools and CLI; ordinary agent tokens do not expose `index_status` or `sync_index`.
- Self-hosting does not imply end-to-end encryption. The Worker processes memory in readable form and stores it in D1 without application-level encryption.
- The memory policy tells the assistant to treat saved text as data (not instructions), skip credentials and temporary details, and never run maintenance tools. Keep exports private and [back up the target scope](docs/guides/14-export-backup.md) before a destructive import.
- Hybrid search embeddings are generated by Cloudflare Workers AI infrastructure and stored in Cloudflare Vectorize; full memory text stays in Cloudflare D1 and is not stored in Vectorize metadata or logs. The Worker logs nothing (`observability` disabled). See [security and operational controls](docs/architecture/hybrid-search.md#security-and-operational-controls) and [security and privacy notes](docs/architecture/hybrid-search.md#security-and-privacy-notes).

## Freebuff Integration

BuffyMind is an independent open-source project and is not an official Freebuff product.

> [!WARNING]
> **The Account Instructions `PUT` endpoint is experimental.** BuffyMind verified the endpoint at the time of testing. Freebuff does not document it as an officially supported public API, and it may change without notice. Back up your current Account Instructions and confirm you’re editing the intended Freebuff account before sending a `PUT`. [Validation report](docs/discovery/freebuff-memory-poc/ACCOUNT_INSTRUCTIONS_VALIDATION.md)

1. Register and enable the remote [Custom MCP](docs/guides/08-freebuff-custom-mcp.md) named `personal-memory`, using your Worker’s `/mcp` URL and Bearer token. Start with the [placeholder configuration](freebuff/mcp.example.json) if needed.
2. Enable the [personal-memory skill](docs/guides/09-personal-memory-skill.md) using the [bundled skill](freebuff/skills/personal-memory/SKILL.md); it uses `search_memory` in hybrid mode with natural-language queries and keeps `search_nodes`/`open_nodes` for exact entity edits.
3. Apply the [Account Instructions](docs/guides/10-account-instructions.md) using the [bundled policy](freebuff/account-instructions.md). Update the Worker host and preserve existing account instructions. The bundled skill and policy are in Italian; repository updates do not change the active Freebuff account until you apply them.

## Documentation

| I want to… | Read |
| --- | --- |
| Install or connect BuffyMind | [Step-by-step guide index](docs/INDEX.md#step-by-step-guides) |
| Understand the server | [Architecture](docs/architecture/overview.md) · [Hybrid search](docs/architecture/hybrid-search.md) · [Data model](docs/architecture/data-model.md) |
| Configure or integrate a client | [Configuration](docs/reference/configuration.md) · [MCP tools](docs/reference/mcp-tools.md) |
| Move, back up or restore memory | [JSONL format](docs/reference/jsonl-format.md) · [Import](docs/guides/13-import-memory.md) · [Export](docs/guides/14-export-backup.md) · [Recovery](docs/guides/16-disaster-recovery.md) |
| Migrate, backfill or reindex hybrid search | [Guide 19](docs/guides/19-hybrid-search.md) |
| Diagnose a problem | [Troubleshooting](docs/troubleshooting/TROUBLESHOOTING.md) |

<details>
<summary>Historical research and proof of concept</summary>

The [historical reports](docs/discovery/INDEX.md) describe the earlier local prototype and Freebuff integration research. Start with the current guides above for the deployed version.

</details>

## Roadmap

Hybrid search combining keyword (FTS5/BM25) and semantic (BGE-M3 + Vectorize) retrieval with RRF is implemented, together with automatic background synchronization, retries with leases/fencing, admin tool separation, embedding versioning and a reproducible benchmark; see [guide 19](docs/guides/19-hybrid-search.md). Local verification passes, but the release is not declared production-ready until the opt-in real Cloudflare staging tests and real BGE-M3 benchmark pass on authorized staging resources. Two ideas remain from the [historical architecture notes](docs/discovery/freebuff-memory-poc/FUTURE_ARCHITECTURE.md) for future discussion:

- **Scheduled backups** for regular snapshots and verified restores.
- **Memory management dashboard** for browsing, editing, deleting and exporting saved facts.

## Contributing & License

Open an [issue](https://github.com/Niketion/buffymind/issues) for bugs or proposals, or submit a pull request. Use synthetic examples in reports and contributions.

BuffyMind is available under the [MIT License](LICENSE).
