-- P1 fix: any real observation modification must reset the retry exhaustion
-- state introduced by 0003, so a modified memory is never permanently excluded
-- from automatic synchronization. Additive: replaces the UPDATE trigger only.
DROP TRIGGER IF EXISTS observations_au;

CREATE TRIGGER observations_au AFTER UPDATE OF content, entity_name, scope ON observations
WHEN old.content <> new.content OR old.entity_name <> new.entity_name OR old.scope <> new.scope
BEGIN
  INSERT INTO observations_fts(observations_fts, rowid, entity_name, content)
  VALUES ('delete', old.id, old.entity_name, old.content);
  INSERT INTO observations_fts(rowid, entity_name, content)
  VALUES (new.id, new.entity_name, new.content);
  DELETE FROM observation_vectors WHERE observation_id = new.id;
  INSERT INTO vector_outbox (observation_id, scope, created_at, updated_at)
  VALUES (
    new.id,
    new.scope,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
  ON CONFLICT(observation_id) DO UPDATE SET
    scope = excluded.scope,
    attempts = 0,
    last_error = NULL,
    claim_token = NULL,
    locked_until = NULL,
    exhausted_at = NULL,
    updated_at = excluded.updated_at;
END;
