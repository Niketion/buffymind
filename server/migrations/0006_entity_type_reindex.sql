-- P1 fix: the embedding text includes entity name, entity type and observation
-- content. When entities.entity_type changes (for example during JSONL merge
-- import), invalidate the affected stored vector state and enqueue the
-- observations for re-embedding. Original observation rows are not modified.
-- No work is queued when the type is unchanged.
CREATE TRIGGER IF NOT EXISTS entities_au_type AFTER UPDATE OF entity_type ON entities
WHEN old.entity_type <> new.entity_type
BEGIN
  DELETE FROM observation_vectors
  WHERE observation_id IN (
    SELECT id FROM observations
    WHERE scope = new.scope AND entity_name = new.name
  );
  INSERT INTO vector_outbox (
    observation_id,
    scope,
    attempts,
    last_error,
    claim_token,
    locked_until,
    exhausted_at,
    created_at,
    updated_at
  )
  SELECT
    id,
    scope,
    0,
    NULL,
    NULL,
    NULL,
    NULL,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM observations
  WHERE scope = new.scope AND entity_name = new.name
  ON CONFLICT(observation_id) DO UPDATE SET
    scope = excluded.scope,
    attempts = 0,
    last_error = NULL,
    claim_token = NULL,
    locked_until = NULL,
    exhausted_at = NULL,
    updated_at = excluded.updated_at;
END;
