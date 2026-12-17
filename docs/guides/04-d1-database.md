# 04 — Create and configure the D1 database

## Goal

Create the D1 database `buffymind-db` and configure the `DB` binding in the Worker. This guide is only for a **new infrastructure**.

## Prerequisites

- Wrangler authenticated (guide 03).
- `server/` folder with `wrangler.jsonc.example`.

## Steps

1. From `server/`, create the D1 database.
2. Copy the output. It contains `database_id`.
3. Create `wrangler.jsonc` from the example file.
4. Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the real ID.
5. Check that the database appears in the list.
6. Do not commit `wrangler.jsonc` if it contains the real account ID. This repository keeps only the example file.

## Commands

```bash
cd server
npx wrangler d1 create buffymind-db
cp wrangler.jsonc.example wrangler.jsonc
# Edit wrangler.jsonc and insert the real database_id
npx wrangler d1 list
```

Expected content of `wrangler.jsonc` (excerpt):

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "buffymind-db",
    "database_id": "<real database_id>",
    "migrations_dir": "migrations"
  }
]
```

## Expected result

- `wrangler d1 create` returns a UUID `database_id`.
- `npx wrangler d1 list` shows `buffymind-db`.
- `wrangler.jsonc` contains the `DB` binding with the correct ID.

## Common errors

- `database_name` already exists: use the existing database or choose another name and update `wrangler.jsonc`.
- Wrong `database_id`: paste the exact value without spaces.
- `wrangler.jsonc` committed by mistake: untrack it. The ID is not a secret, but it is a private identifier.

## Rollback

Delete a database created by mistake with:

```bash
npx wrangler d1 delete buffymind-db
```

The command deletes all data. Export memory first if the database is in use.
