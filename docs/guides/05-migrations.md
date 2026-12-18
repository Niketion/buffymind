# 05: Apply D1 Migrations

Apply migrations `0001` through `0006` before sending real data to the Worker:

- `0001_init.sql`: `entities`, `observations`, `relations`.
- `0002_hybrid_search.sql`: `observations_fts` (FTS5), `observation_vectors`, `vector_outbox`, `vector_delete_queue`, sync triggers, backfill.
- `0003_hardening.sql`: `observation_vectors.schema_version`, `exhausted_at` on queues, `index_meta`.
- `0004_vector_tombstones.sql`: `vector_tombstones` table and indexes.
- `0005_retry_reset_trigger.sql`: replaces `observations_au` so real observation edits reset `exhausted_at` and retry counts.
- `0006_entity_type_reindex.sql`: adds `entities_au_type` trigger to re-enqueue observations when `entity_type` changes.

## Commands

```bash
cd server
npx wrangler d1 migrations apply buffymind-db --local
npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

Expected tables: `d1_migrations`, `entities`, `observations`, `relations`, `observations_fts` (plus `observations_fts_*` shadow tables), `observation_vectors`, `vector_outbox`, `vector_delete_queue`, `vector_tombstones`, and `index_meta`.

## Notes and caveats

- Migrations `0003` through `0006` are additive or trigger-only. Rolling back Worker code (`npx wrangler rollback`) remains compatible with the expanded schema.
- Never edit an already applied migration file; add a new numbered migration instead.
- **D1 SQL export limitation**: Cloudflare D1 SQL export fails when a database contains FTS5 virtual tables. Use JSONL exports (`docs/guides/14-export-backup.md`) for backups. To rebuild FTS5 in place: `INSERT INTO observations_fts(observations_fts) VALUES ('rebuild');`.
- To reset only local dev state:

```bash
rm -rf .wrangler/state/v3/d1
npx wrangler d1 migrations apply buffymind-db --local
```
