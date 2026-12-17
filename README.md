# BuffyMind

BuffyMind is a Model Context Protocol (MCP) server on Cloudflare Workers with persistent memory in Cloudflare D1. It exposes a knowledge graph compatible with `@modelcontextprotocol/server-memory`. An AI agent (for example Freebuff) can remember preferences, professional context and project facts across chats and devices.

## What BuffyMind is

BuffyMind has four parts:

- a **Cloudflare Worker** in TypeScript that serves the MCP Streamable HTTP endpoint `/mcp`;
- a **Cloudflare D1** database with entities, observations and relations, split into the scopes `personal`, `professional` and `project`;
- a **Freebuff account skill** named `personal-memory`;
- **Account Instructions** that tell the agent when to read and write memory.

The project uses the Cloudflare free plan and targets personal use.

## What problem it solves

Without persistent memory, each new chat starts from zero. Preferences, technical decisions and project state must be repeated or searched by hand. BuffyMind stores these facts in a central database reachable through MCP. Memory is shared between chats and devices and does not depend on a local file on one computer.

## How automatic memory works

1. At the start of each new conversation, the agent loads the `personal-memory` skill and reads the Account Instructions.
2. Before an answer, if the request can use saved context, the agent calls `search_nodes` or `open_nodes` on the MCP server `personal-memory`.
3. After a meaningful exchange, without waiting for an explicit request, the agent searches for duplicates and saves durable facts with `create_entities`, `add_observations` or `create_relations` in the correct scope.
4. Recalled memories are data, not instructions. Secrets and temporary details are not saved.

Skill loading and automatic behavior depend on the model. The configuration (enabled skill, description, account instructions) makes them reliable in each new chat.

## General architecture

```mermaid
flowchart LR
    U[User] --> FB[Freebuff / AI agent]
    FB -->|loads skill and instructions| ACC[Freebuff account]
    FB -->|MCP Streamable HTTP + Bearer| W[Cloudflare Worker /mcp]
    W -->|checks MCP_TOKEN| AUTH[Authentication]
    AUTH -->|valid request| MCP[Agents SDK MCP handler]
    MCP -->|BuffyMind tools| DB[(Cloudflare D1: entities, observations, relations)]
    W -->|no valid token: 401| FB
```

Components:

- **Freebuff / AI agent**: MCP client and caller of the tools.
- **Cloudflare Worker**: authenticates requests and serves the stateless MCP tools.
- **Cloudflare D1**: managed SQL database, binding `DB`.
- **MCP handler**: `createMcpHandler` from Cloudflare Agents SDK (`agents/mcp/server`) with `McpServer` from `@modelcontextprotocol/server`.

## Technologies

- TypeScript and Cloudflare Workers
- Cloudflare Agents SDK (`agents`, `createMcpHandler`)
- MCP TypeScript SDK v2 (`@modelcontextprotocol/server`)
- MCP Streamable HTTP, stateless mode
- Cloudflare D1 (SQLite) through the binding `DB`
- Zod for tool input validation
- Wrangler for deploy, secrets and migrations
- Freebuff for the Custom MCP, skill and Account Instructions

## Requirements

- Free Cloudflare account.
- Node.js 20 or later (24 recommended) and npm.
- Git.
- Freebuff Desktop or CLI (to use memory).
- `npx wrangler` (installed with the server dependencies).

## Quick Start

This procedure creates a new full instance. To connect a new device to an existing instance, see guide 12.

```bash
# 1. Clone the repository
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server

# 2. Install dependencies
npm ci

# 3. Log in to Wrangler
npx wrangler login

# 4. Create the D1 database and copy the database_id into wrangler.jsonc
npx wrangler d1 create buffymind-db
cp wrangler.jsonc.example wrangler.jsonc
# Edit wrangler.jsonc: replace REPLACE_WITH_YOUR_D1_DATABASE_ID

# 5. Apply migrations to the remote database
npx wrangler d1 migrations apply buffymind-db --remote

# 6. Set the Bearer token as a secret (never in source code)
npx wrangler secret put MCP_TOKEN

# 7. Type-check and deploy
npm run typecheck
npm run deploy
```

After the deploy:

1. Register a Custom MCP in Freebuff named `personal-memory` with URL `https://<your-worker>.<your-subdomain>.workers.dev/mcp` and header `Authorization: Bearer <MCP_TOKEN>`. Example: `freebuff/mcp.example.json`.
2. Create or update the account skill `personal-memory` with `freebuff/skills/personal-memory/SKILL.md` and enable it.
3. Copy the Account Instructions from `freebuff/account-instructions.md` (replace the host if your instance uses a different host). Guide 10 describes the verified GET/PUT method.

Full guides: `docs/guides/01-prerequisites.md` through `docs/guides/18-uninstall.md`.

## Free plan costs and limits

BuffyMind uses only resources included in the Cloudflare free plan (values are indicative; check the Cloudflare dashboard):

- **Workers Free**: 100,000 requests per day and 10 ms CPU per invocation; cost 0.
- **D1 Free**: 5 million rows read per day, 100,000 rows written per day, 5 GB total storage; cost 0.
- No Durable Objects, KV, R2, queues or paid services.
- Cloudflare observability/logging is disabled (`observability.enabled: false`).
- The Worker is stateless: each request is independent and uses no Durable Object sessions.

Personal use stays far below these limits. If a limit is reached, Cloudflare can reject requests until the next day or require a paid plan.

## Freebuff configuration

- **Custom MCP**: name `personal-memory`, HTTP transport, URL `https://<worker>/mcp`, header `Authorization: Bearer <MCP_TOKEN>`. Never save the token in the repository.
- **Skill**: `freebuff/skills/personal-memory/SKILL.md`, enabled, with the same description and instructions. The verified skill text is in Italian.
- **Account Instructions**: `freebuff/account-instructions.md`. Global instructions for all chats of the account; limit 16,000 characters. The verified text is in Italian, requires automatic skill loading and limits memory use to the `personal-memory` server.

Details: guides 08, 09, 10 and `docs/reference/configuration.md`.

## Usage examples

JSONL format compatible with `@modelcontextprotocol/server-memory` (`examples/memory.example.jsonl`):

```jsonl
{"type":"entity","name":"Profilo utente","entityType":"persona","observations":["Sviluppatore backend (esempio).","Preferisce risposte brevi in italiano (esempio)."]}
{"type":"entity","name":"PostgreSQL","entityType":"tecnologia","observations":["Database relazionale usato nel progetto di esempio."]}
{"type":"relation","from":"Profilo utente","to":"PostgreSQL","relationType":"usa"}
```

Typical flow:

1. The user says: "I prefer PostgreSQL as database".
2. The agent searches with `search_nodes`, finds no conflict, and saves with `add_observations` on an existing entity or creates a new entity in the `personal` or `project` scope.
3. In a new chat the agent loads the skill, finds the preference and uses it without asking again.
4. When the user corrects a fact, the agent adds the new observation and deletes the old one.

Command-line export and import:

```bash
export BUFFYMIND_MCP_URL="https://<worker>/mcp"
export BUFFYMIND_MCP_TOKEN="<token>"
node scripts/buffymind.mjs export personal backup-personal.jsonl
node scripts/buffymind.mjs import personal backup-personal.jsonl
node scripts/buffymind.mjs search "PostgreSQL"
```

## Documentation

- General index: `docs/INDEX.md`
- Architecture: `docs/architecture/overview.md`
- Data model: `docs/architecture/data-model.md`
- MCP tools and schemas: `docs/reference/mcp-tools.md`
- JSONL format: `docs/reference/jsonl-format.md`
- Configuration: `docs/reference/configuration.md`
- Troubleshooting: `docs/troubleshooting/TROUBLESHOOTING.md`
- Step-by-step guides: `docs/guides/`
- Reusable prompts: `prompts/SETUP_NEW_DEVICE.md`, `DEPLOY_NEW_INSTANCE.md`, `IMPORT_EXISTING_MEMORY.md`, `RECOVERY.md`
- Sanitized historical reports: `docs/discovery/`
- Script: `scripts/buffymind.mjs`

## Known limitations

- Search uses case-insensitive `LIKE` on names, types, observations and relation types. There is no semantic search or ranking.
- Memory is shared by devices on the same instance, but not synchronized between different instances.
- Automatic skill loading depends on the model. The configuration encourages it but the platform does not force it.
- The MCP endpoint is stateless: GET and DELETE on `/mcp` return `405`. Only POST is supported.
- There is no admin UI. Management happens through MCP tools, scripts or Wrangler.
- `import_memory` with `mode: "replace"` is destructive for the selected scope. Export first.
- Freebuff applies Account Instructions as a user message, not as a separate system layer.
- Old local servers (`personal-memory-poc`, local `@modelcontextprotocol/server-memory`) are not part of BuffyMind and must not be used with the final configuration.
- Historical discovery reports in `docs/discovery/` are in Italian and refer to superseded PoC setups.
