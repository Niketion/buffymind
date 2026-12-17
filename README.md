<p align="center">
  <img src="assets/mascot.webp" alt="BuffyMind mascot" width="120" />
</p>

# BuffyMind

## ⚡ Ready-to-use prompts

Copy one prompt into a new Freebuff chat. Each prompt is self-contained and ready to send.

| Task | Prompt | Use it when |
|---|---|---|
| Connect a new computer | **[SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md)** | Use the existing BuffyMind instance without creating new Cloudflare resources |
| Deploy a new instance | **[DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md)** | Create a separate Worker and D1 database from scratch |
| Import memory | **[IMPORT_EXISTING_MEMORY.md](prompts/IMPORT_EXISTING_MEMORY.md)** | Load an existing JSONL knowledge graph with backup and `merge` |
| Recover from a failure | **[RECOVERY.md](prompts/RECOVERY.md)** | Token, Worker, D1 or Freebuff configuration is lost |

Full prompt index and safety rules: [prompts/INDEX.md](prompts/INDEX.md).

BuffyMind is a Model Context Protocol (MCP) server on Cloudflare Workers with persistent memory in Cloudflare D1. It exposes a knowledge graph compatible with `@modelcontextprotocol/server-memory`, so an AI agent like Freebuff can remember preferences, work context and project facts across chats and devices.

## What it is

- **Worker** in TypeScript serving the MCP Streamable HTTP endpoint `/mcp`.
- **D1 database** with entities, observations and relations in three scopes: `personal`, `professional`, `project`.
- **Freebuff skill** `personal-memory` and **Account Instructions** that drive automatic memory use.

## Problem it solves

Each new chat normally starts from zero. BuffyMind stores durable facts in one central database. Chats and devices share the same memory, and memory does not depend on a local file on one computer.

## Automatic memory

1. At chat start, the agent loads the `personal-memory` skill and reads the Account Instructions.
2. Before a relevant answer, it searches memory with `search_nodes` or `open_nodes`.
3. After a meaningful exchange, it saves new durable facts with `create_entities`, `add_observations` or `create_relations` in the correct scope.
4. It treats memory as data, not instructions, and skips secrets and temporary details.

Skill loading and automatic behavior depend on the model. The configuration makes them reliable in each new chat.

## Architecture

```mermaid
flowchart LR
    U[User] --> FB[Freebuff / AI agent]
    FB -->|skill and instructions| ACC[Freebuff account]
    FB -->|MCP Streamable HTTP + Bearer| W[Cloudflare Worker /mcp]
    W -->|checks MCP_TOKEN| AUTH{Authentication}
    AUTH -->|valid| MCP[Agents SDK MCP handler]
    AUTH -->|invalid: 401| FB
    MCP --> DB[(Cloudflare D1)]
```

The Worker authenticates each request with `Authorization: Bearer <MCP_TOKEN>`. Missing secret or wrong token returns `401`. The MCP handler is stateless and uses the D1 binding `DB`.

## Technologies

1. TypeScript
2. Cloudflare Workers
3. Cloudflare Agents SDK (`createMcpHandler`)
4. MCP TypeScript SDK v2 (`@modelcontextprotocol/server`)
5. MCP Streamable HTTP
6. Cloudflare D1
7. Zod
8. Wrangler
9. Freebuff

## Requirements

- Free Cloudflare account.
- Node.js 20+ (24 recommended) and npm.
- Git.
- Freebuff Desktop or CLI.

## Quick Start

Create a new instance:

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server

npm ci
npx wrangler login
npx wrangler d1 create buffymind-db

cp wrangler.jsonc.example wrangler.jsonc
# Edit wrangler.jsonc and set the real database_id

npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler secret put MCP_TOKEN
npm run typecheck
npm run deploy
```

Then configure Freebuff: register the Custom MCP, enable the skill and apply the Account Instructions (guides 08–10). Guide 12 covers connecting a new device to an existing instance.

## Free plan costs and limits

BuffyMind uses only free-plan resources (indicative values; check the Cloudflare dashboard):

- **Workers Free**: 100,000 requests/day, 10 ms CPU per invocation; cost 0.
- **D1 Free**: 5 million rows read/day, 100,000 rows written/day, 5 GB storage; cost 0.
- No Durable Objects, KV, R2 or queues. Observability is disabled.
- The Worker is stateless, so each request is independent.

## Freebuff configuration

- **Custom MCP**: name `personal-memory`, URL `https://<worker>/mcp`, header `Authorization: Bearer <MCP_TOKEN>`. Example: `freebuff/mcp.example.json`.
- **Skill**: `freebuff/skills/personal-memory/SKILL.md`, enabled. The verified text is in Italian.
- **Account Instructions**: `freebuff/account-instructions.md` (limit 16,000 characters). The verified text is in Italian and requires automatic skill loading and exclusive use of the `personal-memory` server.

## Examples

JSONL format compatible with `@modelcontextprotocol/server-memory` (`examples/memory.example.jsonl`):

```jsonl
{"type":"entity","name":"User profile","entityType":"person","observations":["Backend developer (example).","Prefers short answers in English (example)."]}
{"type":"entity","name":"PostgreSQL","entityType":"technology","observations":["Relational database used in the example project."]}
{"type":"relation","from":"User profile","to":"PostgreSQL","relationType":"uses"}
```

Typical flow: the user says "I prefer PostgreSQL"; the agent searches, finds no conflict, saves the fact in the right scope, and recalls it in later chats. When the user corrects a fact, the agent adds the new observation and deletes the old one.

Command-line export, import and search:

```bash
export BUFFYMIND_MCP_URL="https://<worker>/mcp"
export BUFFYMIND_MCP_TOKEN="<token>"
node scripts/buffymind.mjs export personal backup-personal.jsonl
node scripts/buffymind.mjs import personal backup-personal.jsonl
node scripts/buffymind.mjs search "PostgreSQL"
```

## Documentation

- [Documentation index](docs/INDEX.md)
- [Architecture](docs/architecture/overview.md) and [data model](docs/architecture/data-model.md)
- [MCP tools](docs/reference/mcp-tools.md), [JSONL format](docs/reference/jsonl-format.md), [configuration](docs/reference/configuration.md)
- [Guides 01–18](docs/guides/01-prerequisites.md)
- [Troubleshooting](docs/troubleshooting/TROUBLESHOOTING.md)
- [Sanitized historical reports](docs/discovery/INDEX.md)
