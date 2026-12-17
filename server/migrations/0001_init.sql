-- BuffyMind schema: knowledge graph compatible with @modelcontextprotocol/server-memory
CREATE TABLE IF NOT EXISTS entities (
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'professional', 'project')),
  name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, name)
);

CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  entity_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (scope, entity_name, content),
  FOREIGN KEY (scope, entity_name) REFERENCES entities (scope, name) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS relations (
  scope TEXT NOT NULL,
  from_name TEXT NOT NULL,
  to_name TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, from_name, to_name, relation_type),
  FOREIGN KEY (scope, from_name) REFERENCES entities (scope, name) ON DELETE CASCADE,
  FOREIGN KEY (scope, to_name) REFERENCES entities (scope, name) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_observations_entity ON observations (scope, entity_name);
CREATE INDEX IF NOT EXISTS idx_relations_scope ON relations (scope);
