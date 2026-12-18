# Operational Prompts

Copy one prompt into a new Freebuff chat. Each prompt is self-contained and states what to read, check, change, and leave untouched.

## How to use

1. Open the file for your task.
2. Copy everything below the `---` separator.
3. Replace any `<placeholder>` values if present.
4. Send it as the first message in a new Freebuff chat on the target machine.
5. Never paste tokens, passwords, or API keys into the chat.

## Prompt selection

| Prompt | Use when | Creates Cloudflare resources? | Related docs |
| --- | --- | --- | --- |
| [SETUP_NEW_DEVICE.md](SETUP_NEW_DEVICE.md) | Connecting another machine to an existing BuffyMind instance | No | Guides 08, 09, 10, 12 |
| [DEPLOY_NEW_INSTANCE.md](DEPLOY_NEW_INSTANCE.md) | Provisioning a new, separate Worker, D1 database, and Vectorize index | Yes | Guides 01 to 10, 19 |
| [IMPORT_EXISTING_MEMORY.md](IMPORT_EXISTING_MEMORY.md) | Loading a JSONL knowledge graph into an existing scope | No | Guides 13, 14, 19 |
| [RECOVERY.md](RECOVERY.md) | Recovering from a lost token, Worker, D1 database, Vectorize index, or Freebuff config | Only if Worker, D1, or Vectorize must be recreated | Guide 16, Troubleshooting |

## Shared safety rules

- Use only the BuffyMind MCP server `personal-memory`. Do not use `personal-memory-poc` or local memory servers.
- Do not repeat discovery, PoC, reverse engineering, or benchmarks.
- Never print, save, or commit secrets, tokens, `wrangler.jsonc` with real IDs, real memory exports, or backups.
- Preserve unrelated skills, Account Instructions, MCP connectors, and Cloudflare resources.
- Default to `import_memory` with `mode: "merge"`. Never run `mode: "replace"` without a fresh backup and explicit user confirmation.

## Related documentation

- [Documentation index](../docs/INDEX.md)
- [Architecture overview](../docs/architecture/overview.md)
- [Configuration reference](../docs/reference/configuration.md)
- [Troubleshooting](../docs/troubleshooting/TROUBLESHOOTING.md)
