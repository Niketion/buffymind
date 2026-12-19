# Ready-to-Use Prompts

Copy one of these prompts into a new Freebuff chat (or another coding agent) to get guided help with a specific BuffyMind task. Each prompt tells the agent only the minimum docs it needs to read, which actions it can run locally, which steps require your manual action or approval, and what safety boundaries to respect.

## How to use

1. Open the prompt file for your task.
2. Copy everything below the `---` line.
3. Send it as the first message in a new chat on the target machine.
4. Never paste tokens, passwords, or API keys into the chat.

## Choose the right prompt

| Prompt | Use when | Provisions Cloudflare resources? | Main docs used |
| --- | --- | --- | --- |
| [DEPLOY_NEW_INSTANCE.md](DEPLOY_NEW_INSTANCE.md) | Setting up a brand-new BuffyMind server from scratch | Yes (Worker, D1, optional Vectorize) | [Getting Started](../docs/GETTING_STARTED.md) |
| [SETUP_NEW_DEVICE.md](SETUP_NEW_DEVICE.md) | Connecting another computer to an existing BuffyMind server | No | [Second Device](../docs/guides/second-device.md) |
| [IMPORT_EXISTING_MEMORY.md](IMPORT_EXISTING_MEMORY.md) | Importing a JSONL memory file into an existing scope | No | [Import and Export](../docs/guides/import-and-export.md) |
| [RECOVERY.md](RECOVERY.md) | Fixing a broken setup after token, Worker, D1, Vectorize, or Freebuff loss | Only if broken resources must be recreated | [Disaster Recovery](../docs/guides/disaster-recovery.md) |

## Shared rules across all prompts

- Never paste or print `MCP_TOKEN`, `MCP_ADMIN_TOKEN`, `CLOUDFLARE_API_TOKEN`, or real memory contents in chat.
- Never commit `server/wrangler.jsonc`, `.dev.vars`, or real memory backups to Git.
- Never automate Freebuff imports, call private Freebuff APIs, or bypass import conflicts by renaming `buffymind.mdc`.
- Preserve all unrelated Cloudflare resources, Cursor rules, skills, connectors, and project instruction files.
- Use `personal-memory` as the only MCP server for BuffyMind operations. If it is unavailable, disabled, or returns `enabled: false`, skip BuffyMind memory operations and continue normally.
