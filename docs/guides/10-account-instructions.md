# 10: Configure Account Instructions

Apply the global BuffyMind policy from [freebuff/account-instructions.md](../../freebuff/account-instructions.md) to your Freebuff account without overwriting unrelated instructions.

> [!WARNING]
> The Account Instructions `PUT` endpoint is unofficial and may change without notice. A successful `PUT` replaces the entire Account Instructions string. Back up your current instructions privately and verify `accountId` before sending a `PUT`.

## Steps

1. Fetch the current instructions using a session token kept only in memory:

```bash
export REDACTED_API_BASE="[redacted-private-api-host]"
export REDACTED_SESSION_TOKEN="<session-token>"

curl -sS "$REDACTED_API_BASE[redacted-private-endpoint]" \
  -H "Authorization: Bearer $REDACTED_SESSION_TOKEN"
```

2. Save the returned `instructions` string privately as a backup if non-empty.
3. Build the new text:
   - Start from `freebuff/account-instructions.md` and replace `buffymind.<your-subdomain>.workers.dev` with your Worker host.
   - If you already have unrelated Account Instructions, keep them and append the BuffyMind policy (do not duplicate it).
   - Keep total length under Freebuff's 16,000-character limit.
4. Write `put-body.json` locally (never commit it) containing only `redactedAccountIdField`, `expected` (current text), and `instructions` (new text), then send `PUT`:

```bash
curl -sS -X PUT "$REDACTED_API_BASE[redacted-private-endpoint]" \
  -H "Authorization: Bearer $REDACTED_SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @put-body.json
```

5. If `PUT` returns `409 Conflict`, re-run `GET` and review before retrying.
6. Re-run `GET` to confirm the saved instructions and `accountId` match.

## Rollback

Run `GET` to read the current text, then send `PUT` with `expected` set to the current text and `instructions` set to your private backup (or `""` to clear).
