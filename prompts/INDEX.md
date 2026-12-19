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
| [DEPLOY_NEW_INSTANCE.md](DEPLOY_NEW_INSTANCE.md) | Provisioning a new, separate Worker, D1 database, and Vectorize index (fresh installation) | Yes | Guides 01 to 10, 19 |
| [IMPORT_EXISTING_MEMORY.md](IMPORT_EXISTING_MEMORY.md) | Loading a JSONL knowledge graph into an existing scope | No | Guides 13, 14, 19 |
| [RECOVERY.md](RECOVERY.md) | Recovering from a lost token, Worker, D1 database, Vectorize index, or Freebuff config | Only if Worker, D1, or Vectorize must be recreated | Guide 16, Troubleshooting |

## Shared safety rules

- Use only the BuffyMind MCP server `personal-memory` for BuffyMind memory operations. If `personal-memory` is unavailable or disabled, `get_memory_policy` is missing or fails, the response is malformed/incomplete/incompatible, or the policy returns `enabled: false`, skip all BuffyMind memory operations for the conversation, continue normally, do not retry, and do not automatically substitute another memory server. Unrelated MCP integrations and explicit user requests remain allowed.
- Disabling the optional `personal-memory` skill alone does not deactivate an imported bootstrap. `MEMORY_POLICY_ENABLED` is a behavioral opt-out, not a server-side authorization boundary.
- Do not repeat discovery, PoC, reverse engineering, or benchmarks.
- Never print, save, or commit secrets, tokens, `wrangler.jsonc` with real IDs, real memory exports, or backups.
- Preserve unrelated Cursor rules, skills, MCP connectors, project instruction files, and Cloudflare resources.
- Use only Freebuff's official user-facing import flow. Never call private Freebuff APIs, use session tokens, or edit Freebuff accounts through unofficial endpoints.
- Import the Cursor bootstrap rule once. On an import conflict, keep the existing import; never rename the file or create a duplicate source to bypass a conflict. Policy updates and `MEMORY_POLICY_ENABLED` changes are served by `get_memory_policy` and do not require reimporting. Fresh installations do not need legacy migration; existing accounts with legacy BuffyMind instructions resolve them only through official Freebuff UI controls or support.
- Default to `import_memory` with `mode: "merge"`. Never run `mode: "replace"` without a fresh backup and explicit user confirmation.

## Related documentation

- [Documentation index](../docs/INDEX.md)
- [Architecture overview](../docs/architecture/overview.md)
- [Configuration reference](../docs/reference/configuration.md)
- [Troubleshooting](../docs/troubleshooting/TROUBLESHOOTING.md)
