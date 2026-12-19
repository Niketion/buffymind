# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.2.x | Yes |
| < 1.2.0 | No |

## Reporting a vulnerability

Report security issues privately through GitHub Security Advisories: open the repository **Security** tab and choose **Report a vulnerability**. Do not open a public issue for suspected vulnerabilities. Include the affected version, reproduction steps, and impact; use synthetic data only and never include real tokens, memory exports, or personal data.

Reports are reviewed on a best-effort basis. No bug bounty or guaranteed response time is offered.

## Deployment security notes

- BuffyMind is self-hosted software. You are responsible for your Cloudflare account, Worker configuration, secrets, and stored data.
- `/mcp` requires HTTPS and a Bearer token checked in constant time against SHA-256 hashes. Use independent random `MCP_TOKEN` (member) and `MCP_ADMIN_TOKEN` (admin) secrets of at least 32 bytes; never commit them or paste them into chats.
- Memory text is stored in **plaintext** in Cloudflare D1. No application-level end-to-end encryption is provided, and BuffyMind does not claim guaranteed privacy protection. Do not store passwords, API keys, tokens, or unapproved sensitive data in memory.
- Vectorize stores embeddings plus minimal metadata (`observationId`, `scope`, `model`, `contentHash`); observations are verified against D1 before returning semantic results.
- `MEMORY_POLICY_ENABLED="false"` is a **behavioral opt-out**, not a server-side authorization boundary. Memory tools and stored data remain reachable with a valid `MCP_TOKEN`. For access control, disable or remove the connector, rotate or revoke tokens, or remove/restrict the Worker.
- Disabling the optional `personal-memory` skill alone does not deactivate an imported bootstrap rule.
- Keep `server/wrangler.jsonc`, `.dev.vars`, real Cloudflare resource identifiers, memory exports/backups, and screenshots containing real data out of Git. Worker observability logging is disabled by default in `wrangler.jsonc.example`.
- Legacy Freebuff account instructions can interfere with current installs. Resolve them only through official Freebuff UI controls or support. Never use private or unofficial Freebuff APIs, session tokens, or account databases.
- Remote staging tests and the staging benchmark are explicitly opt-in, require staging identity verification, and may consume Workers AI/Vectorize quota. Run them only against isolated, empty staging resources with synthetic data.

## Publication note

The current public tree excludes detailed historical discovery/PoC material, production hostnames, and private integration notes. Earlier Git history still contains that historical material and personal author metadata; rewriting history or changing repository visibility requires explicit owner approval. See [docs/releases/v1.2.0-validation.md](docs/releases/v1.2.0-validation.md) for the audit findings and safe publication strategy.
