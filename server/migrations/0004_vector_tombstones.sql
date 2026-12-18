-- P0 hardening: persistent tombstones for vector mutations with uncertain
-- outcome (for example an upsert that timed out at the Worker boundary while
-- Vectorize may still accept it later). Additive only: existing queues and
-- tables are unchanged. D1 remains the source of truth.
CREATE TABLE IF NOT EXISTS vector_tombstones (
  vector_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'professional', 'project')),
  observation_id INTEGER,
  content_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  confirmations INTEGER NOT NULL DEFAULT 0,
  claim_token TEXT,
  locked_until TEXT,
  last_error TEXT,
  settled_at TEXT,
  verify_after TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vector_tombstones_due ON vector_tombstones (verify_after, vector_id);
CREATE INDEX IF NOT EXISTS idx_vector_tombstones_scope ON vector_tombstones (scope);
