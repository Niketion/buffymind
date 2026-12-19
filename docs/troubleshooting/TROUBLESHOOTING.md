# Troubleshooting

Single troubleshooting reference for BuffyMind v1.2.0.

## Quick diagnosis table

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `404 Not found` on `/mcp` | Wrong URL or trailing slash | Use `https://<worker>/mcp` (exact lowercase path) |
| `404 Not found` on `GET /identity` | Called with `MCP_TOKEN` instead of `MCP_ADMIN_TOKEN` | Use `MCP_ADMIN_TOKEN` (by design, member tokens get `404`) |
| `401 {"error":"unauthorized"}` | Missing/wrong Bearer token or `MCP_TOKEN` unset | Send `Authorization: Bearer <token>`; verify `npx wrangler secret list` |
| `405 Method not allowed` | `GET`/`DELETE` on `/mcp` or non-`GET` on `/identity` | Use `POST /mcp` (stateless handler) and `GET /identity` |
| `no such table: entities` | Migration `0001_init.sql` not applied | Run `npx wrangler d1 migrations apply buffymind-db --remote` |
| `no such table: observations_fts` / `vector_outbox` | Migration `0002_hybrid_search.sql` not applied | Apply remote migrations (`0001` through `0006`) |
| `no such column: schema_version` / `no such table: index_meta` | Migration `0003_hardening.sql` not applied | Apply remote migrations |
| `no such table: vector_tombstones` | Migration `0004_vector_tombstones.sql` not applied | Apply remote migrations |
| Invalid `database_id` | Placeholder left in `server/wrangler.jsonc` | Copy the UUID from `npx wrangler d1 list` |
| MCP tools missing in Freebuff | Custom MCP not registered, disabled, or wrong token | Verify connector name `personal-memory`, URL, Bearer header, and enabled toggle; confirm `get_memory_policy` is listed |
| `index_status` / `sync_index` not found | Called with `MCP_TOKEN` | Use `MCP_ADMIN_TOKEN` from the CLI (`BUFFYMIND_MCP_ADMIN_TOKEN`) |
| `Rebuild rate limited` | Atomic `REBUILD_COOLDOWN_MS` (default 10 min) active | Wait for `retryAfterSeconds` or run normal `sync-index --limit 20` batches |
| `state: "degraded"` in `index_status` | Exhausted jobs or incompatible vectors (model/dim/schema mismatch) | Inspect `lastError` and counts; run `sync-index --retry-exhausted` or `--rebuild` |
| `pendingTombstones > 0` | Recent Vectorize timeout awaiting double `getByIds` confirmation | Let cron run (or run `sync-index`); tombstones clear after 2 absence checks once settled or past visibility window |
| Semantic results lag after write | Normal Vectorize eventual consistency (90 to 180 s) | Check `pendingVisibility` and `pendingUpserts`; keyword and hybrid fallback work immediately |
| Hybrid returns `fallback: true` | `AI`/`VECTORIZE` bindings missing, `SEMANTIC_SEARCH_ENABLED="false"`, or transient error | Check bindings, `vars`, and `index_status.lastError`; keyword results remain valid |
| `Semantic search unavailable` in `semantic` mode | Workers AI or Vectorize error/timeout or semantic disabled | Use `mode: "hybrid"` or `"keyword"`; check Cloudflare quotas and `index_status.lastError` |
| Vectorize dimension error | Index created with wrong dimensions or metric | Recreate with `--dimensions=1024 --metric=cosine` and run `sync-index --rebuild` |
| Cron not draining queues | Trigger missing, still propagating (up to 15 min), or semantic disabled | Verify `triggers.crons` (`*/5 * * * *`), check Cloudflare dashboard cron events |
| Host rejected by MCP handler | Custom domain not in `allowedHostnames` | Use `*.workers.dev` or add `allowedHostnames` to `createMcpHandler` in `server/src/index.ts` |
| `create_entities` skips items | Entity name already exists in scope | Use `add_observations` or target another scope |
| `import_memory` reports `skippedLines > 0` | Invalid JSON or missing required fields | Validate against [JSONL format](../reference/jsonl-format.md) and re-import corrected lines with `merge` |
| `buffymind.mdc` missing in Import setup | Rule file missing, invalid frontmatter, or future Freebuff import format change | Run `node scripts/setup-bootstrap.mjs status` then `apply`, confirm `alwaysApply: true`, click **Scan again**. Never rename the file or create duplicate sources. If the importer no longer lists Cursor rules, check [Guide 10](../guides/10-bootstrap-instructions.md) and use project `AGENTS.md`/`CLAUDE.md` fallback |
| `get_memory_policy` not called at chat start | Connector disabled/missing, rule not imported, or model ignored the instruction | Verify `personal-memory` connector, complete the one-time import ([Guide 10](../guides/10-bootstrap-instructions.md)), and test in a new chat. Instruction following is not deterministic. If the connector is unavailable, the tool is missing or fails, the response is malformed/incomplete/incompatible, or policy returns `enabled: false`, skipping memory is expected |
| `get_memory_policy` returns `enabled: false` | `MEMORY_POLICY_ENABLED` set to `false`, `0`, `off`, or `no` on the Worker | Intentional behavioral opt-out. Set `"true"` or remove the variable and redeploy to reactivate; no bootstrap reimport is needed. D1 data is untouched ([Guide 10](../guides/10-bootstrap-instructions.md#5-temporary-deactivation)). This is not an authorization boundary: memory tools remain callable with a valid token |
| `get_memory_policy` missing, fails, or returns malformed/incomplete/incompatible data | Connector disabled, wrong connector name or URL, bad token, older Worker/proxy without the supported contract, or truncated response | The agent skips all BuffyMind memory operations for the conversation, continues normally, does not retry, and does not automatically substitute another memory server; unrelated MCP integrations and explicit requests remain allowed. Verify the connector URL and member token, deploy current Worker code (contract `buffymind-memory-policy/v1`), then start a new conversation \|
| `MEMORY_POLICY_ENABLED=false` does not block tools or data | Expected behavior | It is a behavioral opt-out, not a server-side authorization boundary. Memory tools remain reachable with a valid `MCP_TOKEN`. For access control, disable/remove the connector, rotate/revoke tokens, or remove/restrict the Worker \|
| Disabling the optional skill did not deactivate memory | Imported bootstrap rule is still active | Disabling the optional `personal-memory` skill alone does not deactivate an imported bootstrap. Also disable/remove the connector, set `MEMORY_POLICY_ENABLED="false"`, and/or run `node scripts/setup-bootstrap.mjs remove` ([Guide 10](../guides/10-bootstrap-instructions.md#5-temporary-deactivation)) \|
| Older imported bootstrap lacks newest validation or duplicate-policy guard | Existing import predates contract validation and duplicate-call reuse | It remains compatible with the current Worker and policy changes still do not require reimport. Update the import through the official Freebuff UI when practical; on conflict/already imported, keep existing and accept the limitation. Never bypass with private APIs \|
| Legacy BuffyMind account instructions or outdated `personal-memory` skill | Existing installation from before the versioned bootstrap policy | Back up current instructions privately. Update the skill only through the official Freebuff Skill editor ([Guide 09](../guides/09-personal-memory-skill.md#legacy-migration-existing-installations-only)). Reset account instructions only through an official Freebuff control or explicit Freebuff support authorization; otherwise report blocked pending support. Never call private Freebuff APIs. Fresh installations do not need migration ([Guide 10](../guides/10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only)) |
| Imported account instructions remain after uninstall | Local script cannot change account-side imports | This is expected. They become functionally inactive when the connector is removed or `enabled: false`. Keep them or ask Freebuff support to remove them; do not use private APIs ([Guide 18](../guides/18-uninstall.md)) |
| Import setup shows conflict or already imported | Same source was already imported or its text changed between scans | Keep the existing import. Do not rename the file, create a second source, or call private Freebuff APIs; policy updates are served by `get_memory_policy` without reimport |
| Existing unrelated `buffymind.mdc`, symlink, junction, directory, or unreadable rule path | A user file, link, or unsafe path already uses the dedicated location | Script reports conflict/error and leaves the path and its target unchanged. Review or move it manually before running `apply`; removal never deletes unrelated content or link targets |
| `personal-memory` connector unavailable | Connector disabled, wrong name, URL, or member token | Chat skips all BuffyMind memory operations and continues normally without retrying and without automatically substituting another memory server; unrelated integrations and explicit requests remain allowed. Fix the connector in Freebuff before the next conversation, or re-enable it to reactivate without reimporting the bootstrap |
| Memory deactivated after uninstall | Connector removed, optional skill disabled, local rule removed, or server flag off | D1 data and Cloudflare resources are preserved by default. To reactivate, enable the connector and skill, set `MEMORY_POLICY_ENABLED="true"` or remove it and redeploy; no bootstrap reimport is needed ([Guide 18](../guides/18-uninstall.md#reactivation)) |
| Optional `personal-memory` skill not loaded | Skill disabled, missing, or not needed | The Cursor bootstrap rule is the primary integration; enable the skill only if you want it ([Guide 09](../guides/09-personal-memory-skill.md)). Disabling it alone does not deactivate an imported bootstrap. Existing legacy skills must be updated through the official Freebuff Skill editor |
| D1 SQL export fails | D1 SQL export does not support FTS5 virtual tables | Use `node scripts/buffymind.mjs export-all backups/` ([Guide 14](../guides/14-export-backup.md)) |

## Diagnostic commands

Cloudflare state (run from `server/`):

```bash
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 list
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT scope, COUNT(*) AS n FROM entities GROUP BY scope"
npx wrangler vectorize info buffymind-memory
```

Local bootstrap and admin identity/index checks:

```bash
node scripts/setup-bootstrap.mjs status
curl -i -H "Authorization: Bearer $BUFFYMIND_MCP_ADMIN_TOKEN" "https://<worker-host>/identity"

node scripts/buffymind.mjs index-status
node scripts/buffymind.mjs sync-index --limit 20
node scripts/buffymind.mjs sync-index --retry-exhausted
node scripts/buffymind.mjs search-memory "relational database preference" --mode hybrid
```

Raw MCP initialize probe (pass token via env var, never inline in shell history):

```bash
curl -i -X POST "$BUFFYMIND_MCP_URL" \
  -H "Authorization: Bearer $BUFFYMIND_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

HTTP `200` confirms auth and MCP transport; `401` points to a token or secret mismatch.
