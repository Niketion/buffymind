# Changelog

All notable changes to BuffyMind are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

Product version, memory policy version, and bootstrap contract version are independent identifiers.

## [1.2.1] - 2026-12-19

### Fixed

- `import_memory` in `replace` mode now parses and validates the complete JSONL payload before any database mutation. Empty or whitespace-only payloads, malformed JSON, unknown or invalid records, wrong field types, oversized fields, and dangling relations are rejected with line-specific errors, leaving existing memory and indexes unchanged.
- Replace imports now execute scope deletes/inserts and trigger-driven FTS5 plus vector queue/tombstone bookkeeping in one atomic D1 batch. Execution failures roll back the target scope without affecting other scopes. Merge mode remains non-destructive and tolerant of skipped lines, and import statistics exclude skipped and dangling records.

### Compatibility

- Patch release: no memory-tool API, bootstrap contract, policy text, or D1 migration changes. Policy version remains `1.2.0`; product version is `1.2.1`.

## [1.2.0] - 2026-12-19

### Added

- Stable memory policy response contract: `get_memory_policy` now returns `contract: "buffymind-memory-policy/v1"` alongside `policyId`, independent `version` (`1.2.0`), `policy`, and `enabled`. Product version is centralized in `server/src/version.ts` and MCP server metadata reports `1.2.0`.
- Pure threshold recalculation helpers in `scripts/benchmark-calibration.mjs` used by the staging benchmark and regression tests.
- Regression tests for bootstrap setup edge cases (symlinks, Windows junctions, directories, invalid/unreadable paths), policy validation/version consistency, and pre-fusion threshold recalculation including dual keyword+semantic matches below the semantic threshold.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) for pull requests and pushes to `main`: Node.js 24 with npm caching, `npm ci`, `npm run typecheck:all`, `npm test`, and `npm run test:workers`. No Cloudflare credentials, Workers AI quota, or deployment.
- Public release documentation: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, sanitized `docs/architecture/design-decisions.md`, and release validation report.

### Changed

- Bootstrap rule and optional skill now accept policy responses only when they are valid objects with the expected `policyId`, supported `contract`, non-empty `policy` and `version`, and `enabled: true`. Malformed, incomplete, incompatible, or disabled responses are skipped gracefully without retries.
- When BuffyMind is unavailable or disabled, the agent no longer automatically substitutes another memory server, while unrelated MCP integrations and explicit user requests remain allowed.
- Bootstrap and optional skill reuse an already retrieved policy in the same conversation, preventing duplicate `get_memory_policy` calls.
- Documented that disabling the optional skill alone does not deactivate an imported bootstrap, that `MEMORY_POLICY_ENABLED` is a behavioral opt-out rather than a server-side authorization boundary, and that older imported bootstrap instructions remain compatible but lack the newest validation and duplicate-call safeguards.
- Staging benchmark captures raw keyword and semantic candidates and recalcs each threshold before RRF fusion: semantic candidates are filtered and compactly re-ranked before fusion, valid keyword candidates are preserved, and ranking and Precision@k, Recall@k, MRR, NDCG@5, FPR, and scope violations are recomputed. Candidate thresholds below the deployed `SEMANTIC_MIN_SCORE` are recognized as unreconstructable from deployed responses.
- Benchmark reports distinguish simulated-provider results, offline calibration estimates, and real staging measurements. Documentation corrected to 50 observations, 162 queries (62 calibration, 100 evaluation).
- Documentation, prompts, reference pages, and example configuration updated for version `1.2.0`, contract `buffymind-memory-policy/v1`, legacy limits, benchmark methodology, and lifecycle behavior.
- README and README.it refreshed with value proposition, architecture diagram including bootstrap/dynamic policy/memory engine, CI/license/version/technology badges, reproducible benchmark summary, installation, limitations, and documentation links.

### Fixed

- `scripts/setup-bootstrap.mjs` now inspects paths with `lstat`, refuses symbolic links, Windows junctions, non-directories, and unreadable targets, validates home paths, preserves unrelated files and links, re-validates before writing or deleting, and removes only regular BuffyMind-managed files.
- Corrected hybrid search benchmark calibration documentation that previously reported 136 queries (36 calibration, 100 evaluation).
- Removed hardcoded production hostname references from public scripts and remote staging tests; staging tools now use `BUFFYMIND_PRODUCTION_HOST` as an optional explicit denylist and require staging identity verification.
- Fixed prompt references from `BUFFYMIND_URL` to `BUFFYMIND_MCP_URL`.

### Removed

- Removed detailed historical Freebuff discovery and proof-of-concept material (`docs/discovery/`) from the current public tree. It is preserved in a private archive outside the public repository; only sanitized high-level decisions remain public. This does not remove it from existing Git history; see `SECURITY.md` and the 1.2.0 validation report for the publication strategy.

### Compatibility

- Existing imported bootstrap instructions remain compatible with 1.2.0 Workers because the response contract is additive. A new bootstrap against an older Worker without `contract` safely skips memory operations until the Worker is updated.
- No production memory tool API breaking changes. Existing D1 migrations and data remain valid; no new migration is required.
- Legacy account instructions that conflict with the current host remain an unresolved migration blocker and must be handled only through official Freebuff UI controls or support.
- No new real Cloudflare staging benchmark was run for this release; historical v1.1.0 staging numbers used an earlier dataset and methodology and are not directly comparable.
