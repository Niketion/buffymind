# 18: Uninstall and Remove

Remove BuffyMind from Freebuff and Cloudflare cleanly.

## Steps

1. **Export all scopes first** to private files outside the repository ([Guide 14](14-export-backup.md)).
2. **Disconnect Freebuff**:
   - Delete or disable the `personal-memory` Custom MCP connector.
   - Disable or delete the `personal-memory` skill.
   - Remove the BuffyMind block from Account Instructions via `GET`/`PUT` ([Guide 10](10-account-instructions.md)), preserving any unrelated instructions.
3. **Delete Cloudflare resources** (permanent and irreversible):

```bash
cd server
npx wrangler delete
npx wrangler d1 delete buffymind-db
npx wrangler vectorize delete buffymind-memory   # optional
npx wrangler logout
```

Deleting D1 without an export permanently destroys all stored memories. To reinstall later, redeploy from [Guide 07](07-deploy-server.md) and import your backups ([Guide 13](13-import-memory.md)).
