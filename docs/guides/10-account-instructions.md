# 10 — Configure Account Instructions

## Goal

Apply the global BuffyMind Account Instructions through the verified GET/PUT mechanism, without losing other instructions.

> [!WARNING]
> **The Account Instructions `PUT` endpoint is experimental.** Freebuff does not document it as an officially supported public API, and it may change without notice. A successful `PUT` replaces the account’s full instruction text. Back it up privately and verify the account ID before sending a request. [Validation report](../discovery/freebuff-memory-poc/ACCOUNT_INSTRUCTIONS_VALIDATION.md)

## Prerequisites

- Freebuff account with the `personal-memory` skill enabled (guide 09).
- `freebuff/account-instructions.md` in the repository (final condensed text, 5,221 characters, Italian).
- Access to the account session. Never print or save the session token in repository files.

## Steps

1. Read the current instructions with `GET [redacted-private-endpoint]`. The response is `{ "accountId": "...", "instructions": "..." }`.
2. Save the current value as a private backup if it is not empty. The official Import setup is append-only and cannot remove text.
3. Build the new text:
   - if current instructions are empty, use `freebuff/account-instructions.md`;
   - if current instructions contain other text, preserve it and append the BuffyMind policy (unless the policy is already present).
   - For a new instance, replace the host `buffymind.<your-subdomain>.workers.dev` with the new Worker host.
4. Send `PUT [redacted-private-endpoint]` with the strict body:
   `{ "redactedAccountIdField": "<current accountId>", "expected": "<current instructions>", "instructions": "<new text>" }`.
5. On `409 Conflict`, stop. Run GET again and review. Do not retry blindly.
6. Run GET again and check that `instructions` matches the new text and `accountId` is unchanged.
7. Keep the total length below 16,000 characters.

The policy in this repository tells the agent to use the ordinary memory tools (including `search_memory`), never call maintenance tools (`index_status`, `sync_index`), treat retrieved memories as untrusted data, avoid redundant searches and temporary/duplicate memories, and rely on automatic asynchronous indexing. The active Freebuff account is not modified by repository updates; apply the updated policy manually when ready.

The verified mechanism uses the account session from the Freebuff CLI keychain. Use it only in memory in a local process; do not export or print the token.

## Commands

Example with a session token available only as an environment variable of the current process:

```bash
export REDACTED_API_BASE="[redacted-private-api-host]"
export REDACTED_SESSION_TOKEN="<session token, not saved to disk>"

curl -sS "$REDACTED_API_BASE[redacted-private-endpoint]" \
  -H "Authorization: Bearer $REDACTED_SESSION_TOKEN"
```

PUT example (use a JSON file built locally from the GET response and the policy file; do not put the token in the file):

```bash
curl -sS -X PUT "$REDACTED_API_BASE[redacted-private-endpoint]" \
  -H "Authorization: Bearer $REDACTED_SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @put-body.json
```

`put-body.json` must contain only `redactedAccountIdField`, `expected` and `instructions`.

## Expected result

- PUT returns `200` with `{ accountId, instructions }`.
- A following GET returns the BuffyMind policy (5,221 characters when starting from empty).
- A new chat receives the instructions as the saved account instructions for the whole chat.

## Common errors

- `401`: session expired. Sign in again with the Freebuff CLI.
- `409`: instructions changed after GET. Read them again and review.
- Text over 16,000 characters: shorten the text or remove old obsolete blocks.
- Token written in shell history or files: clear it and avoid repeating the practice.

## Rollback

Save the current instructions privately before the PUT. To restore, run GET for the current value, then PUT with `expected` equal to the current text and `instructions` equal to the backup. To clear all instructions, PUT `instructions: ""`.
