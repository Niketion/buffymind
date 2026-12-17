# Ready-to-use prompts

Copy one prompt into a new Freebuff chat. Each prompt is self-contained: it tells the agent what to read, what to check, what to change and what not to touch. No prior chat context is needed.

## How to use a prompt

1. Open the file for your task from the table below.
2. Copy the text after the `---` line.
3. Replace any placeholder in angle brackets, if present.
4. Send it as the first message of a new Freebuff conversation on the target computer.
5. Never paste tokens, passwords or API keys into the chat. The prompt asks for them through secure methods.

## Choose the right prompt

| Prompt | Use it when | What it does | Does it create Cloudflare resources? | Related guides |
|---|---|---|---|---|
| [Set up a new device](SETUP_NEW_DEVICE.md) | You have a new computer and want to use the **existing** BuffyMind instance | Checks the account, registers the existing Custom MCP if missing, enables/fixes the `personal-memory` skill and Account Instructions, preserves everything else | No | 08, 09, 10, 12 |
| [Deploy a new instance](DEPLOY_NEW_INSTANCE.md) | You want a **separate** BuffyMind infrastructure from scratch | Creates Worker and D1 database, applies migrations, sets `MCP_TOKEN` as a secret, deploys, configures Freebuff | Yes, new Worker and D1 database | 01–10 |
| [Import existing memory](IMPORT_EXISTING_MEMORY.md) | You have a JSONL knowledge graph to load into BuffyMind | Validates the file, exports a backup of the target scope, imports with `merge` (never `replace` unless confirmed), reports skipped lines | No | 13, 14 |
| [Recover BuffyMind](RECOVERY.md) | Token lost, Worker or D1 missing, Freebuff configuration lost, or skill not loaded | Diagnoses the failure and repairs only the missing piece; restores data from per-scope backups when needed | Only if the Worker or D1 must be recreated | 16, 17 |

## Safety rules common to all prompts

- Use only the BuffyMind MCP server `personal-memory`. Do not use `personal-memory-poc` or local memory servers.
- Do not repeat discovery, PoC, reverse engineering or benchmarks.
- Do not print, save or commit secrets, tokens, real memory files or backups.
- Preserve other skills, instructions, integrations and Cloudflare resources.
- Prefer `import_memory` mode `merge`. Never use `replace` without explicit confirmation and a fresh backup.

## Related files

- [Documentation index](../docs/INDEX.md)
- [Architecture](../docs/architecture/overview.md)
- [Configuration reference](../docs/reference/configuration.md)
- [Troubleshooting](../docs/troubleshooting/TROUBLESHOOTING.md)
