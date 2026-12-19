# Contributing to BuffyMind

Thank you for helping improve BuffyMind. Keep changes focused, correct, and aligned with the existing architecture: no unnecessary features, dependencies, or abstractions.

## Development setup

Requirements: Git, Node.js `>= 22.19.0` (24 LTS recommended), and npm.

```bash
cd server
npm ci
npm run typecheck:all
npm test
npm run test:workers
```

- `npm run typecheck:all` checks Worker source and tests.
- `npm test` runs unit/integration tests, including setup-bootstrap and benchmark-calibration regressions, with deterministic fake embeddings.
- `npm run test:workers` runs the pinned Wrangler/Miniflare workerd checks.
- `npm run benchmark` runs the local synthetic benchmark with a simulated embedding provider (not BGE-M3). Do not tune on the evaluation split.

CI runs the same three checks on pull requests and pushes to `main` with Node.js 24. CI does not use Cloudflare credentials, Workers AI quota, or deployments.

## Remote staging tests

Remote staging tests and the staging benchmark are opt-in and require explicit environment variables (see [Hybrid Search Operations](docs/guides/hybrid-search-operations.md#6-opt-in-staging-validation-and-real-benchmark)). They must use isolated, empty staging resources, synthetic data only, and bounded requests. Ask before running an expensive full benchmark because it consumes Workers AI and Vectorize quota. Keep production hostnames out of the repository; use `BUFFYMIND_PRODUCTION_HOST` locally if you want an explicit denylist.

## Pull requests

- Keep pull requests small and explain the problem and behavior change.
- Add focused regression tests for bug fixes or edge cases.
- Update documentation, prompts, and reference pages when behavior, configuration, version, or policy text changes.
- Preserve product, memory-policy, and bootstrap-contract version independence. Bump product version consistently in `server/package.json`, `server/package-lock.json`, `server/src/version.ts`, docs, and MCP metadata.
- Do not add D1 migrations unless necessary; if needed, add a new numbered migration and update tests. Never edit an applied migration in place.
- Use only official user-facing Freebuff flows. Do not add unofficial/private Freebuff API calls or reverse-engineering material to the public repository.

## Data and secrets

- Use synthetic data only in tests, examples, issues, and pull requests.
- Never commit tokens, `.dev.vars`, `server/wrangler.jsonc` with real IDs, memory exports/backups, or personal data.
- Do not include real Cloudflare resource identifiers or production hostnames; use placeholders such as `<worker-host>`.
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
