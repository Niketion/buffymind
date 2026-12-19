# Architectural Decisions (Public Summary)

This document keeps the high-level decisions that explain BuffyMind's public architecture. Detailed historical discovery notes, internal client research, and proof-of-concept artifacts are kept in a private archive outside this repository.

## Product boundary

- BuffyMind is an independent, self-hosted remote MCP memory server. It is not an official Freebuff product and does not rely on private or unofficial APIs.
- Cloudflare D1 is the source of truth for entities, observations, relations, and FTS5. Vectorize and Workers AI provide optional semantic retrieval and are synchronized asynchronously through D1 queues and tombstones.
- Three scopes (`personal`, `professional`, `project`) keep unrelated memory separate. Keyword search is always available; semantic and hybrid search degrade to keyword search when bindings are missing, disabled, or unavailable.

## Dynamic policy and bootstrap

- The client bootstrap is deliberately minimal and stable. It does not embed the full operational policy.
- On each new conversation, the bootstrap or optional skill calls `get_memory_policy` once on the `personal-memory` MCP connector. If both are loaded, the already retrieved result is reused to prevent duplicate calls.
- The policy response is a versioned contract with `policyId`, `contract`, `version`, non-empty `policy` text, and `enabled`. Clients accept it only when the contract is supported and `enabled: true`. Malformed, incomplete, incompatible, or disabled responses fail closed: BuffyMind memory operations are skipped for that conversation without retrying, while the chat continues normally.
- When BuffyMind is unavailable or disabled, automatic substitution with another memory server is avoided. This does not restrict unrelated MCP integrations or explicit user requests.
- Policy updates are served by the Worker and do not require reimporting the bootstrap. Updating the bootstrap to gain new client-side validation or duplicate-call safeguards requires the official Freebuff import flow; legacy imports remain compatible because response additions are backward-compatible.
- Disabling the optional `personal-memory` skill alone does not deactivate an imported bootstrap rule.

## Behavioral opt-out vs authorization

`MEMORY_POLICY_ENABLED="false"` is a behavioral opt-out. It makes `get_memory_policy` return `enabled: false` so compliant clients skip BuffyMind memory operations without reimporting anything. It is not a server-side authorization boundary: the memory tools remain callable with a valid `MCP_TOKEN` and D1 data remains accessible. Real access control comes from disabling or removing the connector, rotating or revoking tokens, or removing/restricting the Worker.

## Retrieval evaluation

- Calibration and evaluation splits are disjoint: 50 synthetic observations and 162 queries (62 calibration, 100 evaluation).
- Candidate thresholds are applied to semantic candidates before Reciprocal Rank Fusion; valid keyword candidates are preserved and fusion is recalculated from the filtered lists. Metrics are computed from the recalculated results.
- Simulated-provider results, offline calibration estimates, and real Cloudflare staging measurements are reported separately. Simulated embeddings are not BGE-M3.
- Real staging benchmarks use isolated, empty staging resources, bounded requests, synthetic data only, and explicit approval because they consume Workers AI and Vectorize quota.

## Release and security boundaries

- Product, memory-policy, and bootstrap-contract versions are independent identifiers.
- Only official user-facing integration flows are documented. No private endpoints, session tokens, real Cloudflare resource identifiers, personal memory exports, or reverse-engineering material belong in the public repository or its history.
- Memory text is stored in plaintext in D1. Vectorize receives embeddings and minimal metadata, not raw observation text. No claim of guaranteed privacy or complete protection against data loss is made.
