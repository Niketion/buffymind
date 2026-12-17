# 05 — Configure migrations

## Goal

Apply the BuffyMind D1 schema (tables `entities`, `observations`, `relations`) to the local and remote database.

## Prerequisites

- D1 database created and configured (guide 04).
- File `server/migrations/0001_init.sql` in the repository.

## Steps

1. Check that the migration file exists.
2. Apply the migration to the local development database.
3. Apply the migration to the remote database.
4. Check that the tables exist.
5. Complete this guide **before** using the Worker with real data.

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

Expected tables: `d1_migrations`, `entities`, `observations`, `relations`.

## Expected result

- `migrations apply` reports `0001_init.sql` as applied (or already applied).
- The query returns `entities`, `observations` and `relations`.

## Common errors

- `database not found`: check `database_name` in `wrangler.jsonc` and `wrangler d1 list`.
- `table already exists`: the migration is already applied. This is not an error if `d1_migrations` lists it.
- Migration applied before setting `database_id`: fix `wrangler.jsonc` and repeat.

## Rollback

There is no single production rollback command. For a local development database you can recreate the local state:

```bash
rm -rf .wrangler/state/v3/d1
npx wrangler d1 migrations apply buffymind-db --local
```

To drop tables in a test database, use `DROP TABLE observations; DROP TABLE relations; DROP TABLE entities;` with care, after an export.
