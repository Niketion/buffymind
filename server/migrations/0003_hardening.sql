-- Hardening migration: retry exhaustion tracking, embedding schema version and
-- lightweight operational metadata. Additive only: no existing table or row is
-- dropped, so a Worker rollback stays compatible with the expanded schema.

ALTER TABLE observation_vectors ADD COLUMN schema_version TEXT NOT NULL DEFAULT 'v1';

ALTER TABLE vector_outbox ADD COLUMN exhausted_at TEXT;
ALTER TABLE vector_delete_queue ADD COLUMN exhausted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_vector_outbox_exhausted ON vector_outbox (exhausted_at);
CREATE INDEX IF NOT EXISTS idx_vector_delete_exhausted ON vector_delete_queue (exhausted_at);

CREATE TABLE IF NOT EXISTS index_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
