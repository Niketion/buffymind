-- Hybrid search schema: FTS5 keyword index and persistent vector sync queues.
-- D1 remains the source of truth. Triggers keep FTS5 and the vector outbox
-- synchronized in the same D1 transaction as every memory write.

CREATE VIRTUAL TABLE IF NOT EXISTS observations_fts USING fts5(
  entity_name,
  content,
  content='observations',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS observation_vectors (
  observation_id INTEGER PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'professional', 'project')),
  vector_id TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  indexed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vector_outbox (
  observation_id INTEGER PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'professional', 'project')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  claim_token TEXT,
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vector_outbox_claim ON vector_outbox (locked_until, observation_id);
CREATE INDEX IF NOT EXISTS idx_vector_outbox_scope ON vector_outbox (scope);

CREATE TABLE IF NOT EXISTS vector_delete_queue (
  vector_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'professional', 'project')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  claim_token TEXT,
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vector_delete_claim ON vector_delete_queue (locked_until, vector_id);
CREATE INDEX IF NOT EXISTS idx_vector_delete_scope ON vector_delete_queue (scope);

CREATE TRIGGER IF NOT EXISTS observations_ai AFTER INSERT ON observations BEGIN
  INSERT INTO observations_fts(rowid, entity_name, content)
  VALUES (new.id, new.entity_name, new.content);
  INSERT INTO vector_outbox (observation_id, scope, created_at, updated_at)
  VALUES (
    new.id,
    new.scope,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
  ON CONFLICT(observation_id) DO UPDATE SET
    scope = excluded.scope,
    updated_at = excluded.updated_at;
END;

CREATE TRIGGER IF NOT EXISTS observations_ad AFTER DELETE ON observations BEGIN
  INSERT INTO observations_fts(observations_fts, rowid, entity_name, content)
  VALUES ('delete', old.id, old.entity_name, old.content);
  DELETE FROM vector_outbox WHERE observation_id = old.id;
  DELETE FROM observation_vectors WHERE observation_id = old.id;
  INSERT INTO vector_delete_queue (vector_id, scope, created_at, updated_at)
  VALUES (
    'obs-' || old.id,
    old.scope,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
  ON CONFLICT(vector_id) DO UPDATE SET
    scope = excluded.scope,
    updated_at = excluded.updated_at;
END;

CREATE TRIGGER IF NOT EXISTS observations_au AFTER UPDATE OF content, entity_name, scope ON observations BEGIN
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
    updated_at = excluded.updated_at;
END;

-- Backfill indexes for observations that already exist before this migration.
INSERT INTO observations_fts(observations_fts) VALUES ('rebuild');

INSERT INTO vector_outbox (observation_id, scope, created_at, updated_at)
SELECT
  id,
  scope,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM observations
WHERE 1 = 1
ON CONFLICT(observation_id) DO NOTHING;
