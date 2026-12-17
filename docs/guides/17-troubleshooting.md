# 17 — Troubleshooting

## Goal

Find and fix common problems with deployment, authentication, MCP connection, skill loading and memory operations.

## Prerequisites

- Access to the repository, `server/` folder and Freebuff settings.
- Wrangler authenticated for server-side checks.

## Steps

1. Identify the layer: Cloudflare deploy, D1 schema, authentication, Freebuff Custom MCP, skill, Account Instructions or agent behavior.
2. Run the smallest diagnostic check for that layer.
3. Apply the fix from the table below.
4. Do not repeat deploy, migrations or imports blindly.

## Commands

```bash
cd server
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 list
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT scope, COUNT(*) AS n FROM entities GROUP BY scope"
```

| Symptom | Cause | Fix |
|---|---|---|
| `404` on `/mcp` | Wrong path or URL | Use `https://<worker>/mcp` |
| `401` with correct token | Header format or missing `MCP_TOKEN` secret | Use `Authorization: Bearer <token>`; set secret with `wrangler secret put MCP_TOKEN` |
| `405` on GET/DELETE | Stateless handler | Use POST only |
| `no such table` | Remote migrations missing | `npx wrangler d1 migrations apply buffymind-db --remote` |
| Tools missing in Freebuff | Custom MCP disabled, wrong URL/token or server name | Check name `personal-memory`, URL and header; enable it |
| Skill not loaded | Skill disabled or description changed | Enable skill, restore description from `freebuff/skills/personal-memory/SKILL.md` |
| Account Instructions missing | PUT not done or over limit | GET current state; apply `freebuff/account-instructions.md` (max 16,000 chars) |
| Protocol/host error | Custom domain not allowed by handler | Use `workers.dev` URL or add `allowedHostnames` |
| Entity not created | Name already exists in scope | Use `add_observations` or another scope |
| Relation not created | Entity missing or duplicate relation | Create entities first in the same scope |
| `skippedLines > 0` on import | Invalid JSONL lines | Fix lines; use `examples/memory.example.jsonl` as template |
| Memory shared wrongly between devices | Different accounts or instances | Use the same Freebuff account and URL; remove old local memory servers |

## Expected result

- Each check gives a clear answer about the failing layer.
- The fix resolves the symptom without changing unrelated configuration.
- No token is printed or saved in logs or files.

## Common errors

- Running Wrangler outside `server/`: `Missing entry-point`.
- Using a custom domain without `allowedHostnames`: host validation error.
- Rotating `MCP_TOKEN` without updating Freebuff: all calls return `401`.
- Importing with `replace` on the wrong scope: restore backup.

## Rollback

Each fix is reversible:

- Secret change: set a new token and update Freebuff.
- Migration: apply a corrective migration; restore data from export if needed.
- Skill/instructions: restore previous text saved in Settings or backup.
- Custom MCP: remove or disable it in Freebuff.

Full reference: `docs/troubleshooting/TROUBLESHOOTING.md`.
