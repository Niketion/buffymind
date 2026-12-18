# 09: Configure the `personal-memory` Skill

Install and enable the account-level `personal-memory` skill so Freebuff loads the memory protocol automatically at the start of every chat.

## Steps

1. Open Freebuff > Settings > Skills.
2. Create or edit a skill named `personal-memory`.
3. Copy the description and instructions from [freebuff/skills/personal-memory/SKILL.md](../../freebuff/skills/personal-memory/SKILL.md). Replace `buffymind.<your-subdomain>.workers.dev` with your Worker hostname.
4. Confirm the skill is enabled (`enabled: true`) and save. Freebuff syncs account skills across web and Desktop.

## API alternative

The skill can also be read and updated via `[redacted-private-endpoint]`:
- `GET [redacted-private-endpoint]`
- `PUT [redacted-private-endpoint]` with `{ revision, settings: { skills: [...] } }` and `enabled: true`.

Never store session tokens in repository files. Preserve unrelated skills such as `find-skills`.

## Common issues

- Skill saved with `enabled: false`: re-enable it in settings.
- Instructions referencing `personal-memory-poc` or local servers: replace completely with `freebuff/skills/personal-memory/SKILL.md`.
- Outdated instructions missing `search_memory`: update from the current repository file.

To roll back, disable or revert the skill in Freebuff settings. D1 data and the Worker are unaffected.
