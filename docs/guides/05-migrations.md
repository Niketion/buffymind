# 05 — Configure migrations

## Goal

Apply the BuffyMind D1 schema to the local and remote database:

- `0001_init.sql`: graph tables `entities`, `observations`, `relations`.
- `0002_hybrid_search.sql`: FTS5 table `observations_fts`, triggers, vector state (`observation_vectors`) and persistent sync queues (`vector_outbox`, `vector_delete_queue`).
- `0003_hardening.sql`: additive hardening columns (`observation_vectors.schema_version`, `exhausted_at` on both queues) and `index_meta` for sync/rebuild metadata.

## Prerequisites

- D1 database created and configured (guide 04).
- Migration files in `server/migrations/`.

## Steps

1. Check that the migration files exist.
2. Apply the migrations to the local development database.
3. Apply the migrations to the remote database.
4. Check that the tables exist.
5. Complete this guide **before** using the Worker with real data.
6. After `0002_hybrid_search.sql`, existing observations are automatically added to the FTS5 index and queued for vector backfill (see guide 19).
7. `0003_hardening.sql` is additive and safe for existing data; it does not drop or rewrite graph tables. A previous Worker version keeps working against the expanded schema.

## Commands

```bash
cd server
ls migrations
npx wrangler d1 migrations list buffymind-db --local
npx wrangler d1 migrations apply buffymind-db --local
npx wrangler d1 migrations list buffymind-db --remote
npx wrangler d1 migrations apply buffymind-db --remote
npx wrangler d1 execute buffymind-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

Expected tables: `d1_migrations`, `entities`, `observations`, `relations`, `observations_fts`, `observation_vectors`, `vector_outbox`, `vector_delete_queue`, `index_meta` (plus SQLite internal FTS tables whose names start with `observations_fts_`).

## Expected result

- `migrations apply` reports `0001_init.sql`, `0002_hybrid_search.sql` and `0003_hardening.sql` as applied (or already applied).
- The query returns the graph tables, the FTS5 virtual table, the vector sync tables and `index_meta`.
- `vector_outbox` contains one row per existing observation if data was already present before `0002`; `exhausted_at` is NULL for existing rows.

## Common errors

- `database not found`: check `database_name` in `wrangler.jsonc` and `wrangler d1 list`.
- `table already exists` / `index ... already exists` / `duplicate column name`: the migration is already applied or the schema drifted. Check `d1_migrations`; do not edit an applied migration, add a corrective one.
- `FTS5` syntax error: check that the migration file was not modified and re-run with the pinned Wrangler version (`npm ci`).
- Migration applied before setting `database_id`: fix `wrangler.jsonc` and repeat.
- `no such column: schema_version` / `no such table: index_meta`: `0003_hardening.sql` not applied.

## Rollback

There is no single production rollback command. For a local development database you can recreate the local state:

```bash
rm -rf .wrangler/state/v3/d1
npx wrangler d1 migrations apply buffymind-db --local
```

Worker code rollback (`npx wrangler rollback`) is compatible with migration 0003 because the change is additive: old code ignores `schema_version`, `exhausted_at` and `index_meta` defaults. Do not drop tables or columns on a database with real memories without an explicit backup and approval.

To revert only the hybrid/hardening schema in a test database (after an export):

```sql
DROP TRIGGER IF EXISTS observations_ai;
DROP TRIGGER IF EXISTS observations_ad;
DROP TRIGGER IF EXISTS observations_au;
DROP TABLE IF EXISTS observations_fts;
DROP TABLE IF EXISTS observation_vectors;
DROP TABLE IF EXISTS vector_outbox;
DROP TABLE IF EXISTS vector_delete_queue;
DROP TABLE IF EXISTS index_meta;
```

Keep in mind Cloudflare D1 SQL export does not support databases with virtual tables; use BuffyMind JSONL exports for backups (see [Hybrid search](../architecture/hybrid-search.md#backup-disaster-recovery-and-rollback)). To rebuild FTS5 without dropping it: `INSERT INTO observations_fts(observations_fts) VALUES ('rebuild');`.
