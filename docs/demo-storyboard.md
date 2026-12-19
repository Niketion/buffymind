# Demo Storyboard (60–90 seconds)

Use **synthetic data only** (invented preferences and projects, no real names, memories, tokens, hostnames, or Cloudflare IDs). Do not fabricate benchmark results, recordings, or successful integrations. If recording, use a fresh isolated test instance and a new synthetic account state.

| Time | Shot / Screen | Voiceover / Caption | On-screen synthetic data | What it demonstrates |
| --- | --- | --- | --- | --- |
| 0:00–0:08 | Title card with mascot and architecture snippet | "BuffyMind gives your AI assistant durable, self-hosted memory over MCP." | BuffyMind logo, "self-hosted · Cloudflare Workers · MCP" | Clear value proposition |
| 0:08–0:22 | New chat 1; `personal-memory` connector shown enabled | "In a new conversation, the minimal bootstrap asks the server for its current memory policy once." | Synthetic user message: "For the demo API, I prefer PostgreSQL and short answers." | Bootstrap + dynamic policy activation |
| 0:22–0:34 | Tool call trace (synthetic) shows `get_memory_policy` returning `policyId`, `contract`, non-empty `policy`/`version`, `enabled: true`, then `search_memory`, `search_nodes`, `create_entities` / `add_observations` | "Only a valid, enabled policy is followed. Durable facts are saved automatically in the right scope." | Synthetic tools: `add_observations` on entity `Demo API` in scope `project` with "Prefers PostgreSQL" | Automatic memory persistence and scope selection |
| 0:34–0:44 | Short view of stored entity (synthetic) via `open_nodes` | "The write commits to D1 immediately; vector indexing happens asynchronously." | Entity `Demo API` with synthetic observations only | Storage and architecture clarity |
| 0:44–1:00 | New chat 2; ask a question without mentioning memory | "In a new conversation, BuffyMind recalls the saved context before replying." | User: "Which database should we use for the demo API?" Assistant references PostgreSQL and short answers; caption "Recall in a new conversation" | Recall across conversations |
| 1:00–1:15 | Show `get_memory_policy` with `enabled: false` after setting `MEMORY_POLICY_ENABLED="false"` on an isolated demo instance | "Setting the policy flag off is a behavioral opt-out: clients skip BuffyMind memory operations without reimporting the bootstrap. It is not an access-control boundary." | Synthetic config snippet and response with `enabled: false`; caption "Behavioral opt-out — use connector removal or token rotation for access control" | Policy deactivation and honest security boundary |
| 1:15–1:30 | New chat 3 with connector disabled or policy disabled; then closing card | "If BuffyMind is unavailable or disabled, the assistant continues normally, does not retry, and does not substitute another memory server. Unrelated MCP tools keep working." | Synthetic chat reply without memory call; closing links to README and docs | Graceful fail-closed behavior and limitations |

Optional replacement for the last shot if the policy-disabled demo is not available in the test setup: show disabling/removing the `personal-memory` connector and a new chat continuing normally without a BuffyMind tool call. Label it as the connector-unavailable path rather than the policy-flag path.

## Recording checklist

- Use only synthetic entities, observations, queries, and placeholder hostnames/tokens.
- Do not show real account instructions, memory exports, Cloudflare dashboards with real resource IDs, or browser tabs with private data.
- Do not edit or speed up tool output in a way that implies a successful call that did not happen. If a tool call is omitted or fails in the recording environment, state that in the caption or re-record with a working isolated setup.
- Keep the distinction clear: "policy disabled" (`enabled: false`) and "connector unavailable" are different failure paths.
- Mention that automatic activation is probabilistic in Freebuff, not deterministic.
