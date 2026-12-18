# 04: Create and Configure the D1 Database

Only needed for a new BuffyMind instance.

## Create the database and local config

```bash
cd server
npx wrangler d1 create buffymind-db
cp wrangler.jsonc.example wrangler.jsonc
```

On PowerShell, use `Copy-Item wrangler.jsonc.example wrangler.jsonc`.

Edit `server/wrangler.jsonc` and replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the UUID printed by `wrangler d1 create`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "buffymind-db",
    "database_id": "<your-database-id>",
    "migrations_dir": "migrations"
  }
]
```

Verify the database exists:

```bash
npx wrangler d1 list
```

Keep `server/wrangler.jsonc` untracked (it is listed in `.gitignore`). If you already host another BuffyMind instance in the same Cloudflare account, pick an unused database name and update both `database_name` and the migration commands accordingly.

## Delete a database created by mistake

```bash
npx wrangler d1 delete buffymind-db
```

This deletes all rows permanently. Export memory first if the database holds real data.
