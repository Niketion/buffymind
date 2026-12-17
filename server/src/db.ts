export const SCOPES = ["personal", "professional", "project"] as const;
export type Scope = (typeof SCOPES)[number];

export interface EntityInput {
  name: string;
  entityType: string;
  observations?: string[];
}

export interface RelationInput {
  from: string;
  to: string;
  relationType: string;
}

export interface GraphEntity {
  name: string;
  entityType: string;
  observations: string[];
  scope: Scope;
}

export interface GraphRelation {
  from: string;
  to: string;
  relationType: string;
  scope: Scope;
}

export interface Graph {
  entities: GraphEntity[];
  relations: GraphRelation[];
}

const iso = () => new Date().toISOString();

function escapeLike(value: string): string {
  return value.toLowerCase().replace(/[\\%_]/g, "\\$&");
}

export async function readGraph(db: D1Database, scope?: Scope): Promise<Graph> {
  const where = scope ? " WHERE scope = ?" : "";
  const binds = scope ? [scope] : [];
  const [entitiesRes, observationsRes, relationsRes] = await db.batch([
    db.prepare(`SELECT scope, name, entity_type FROM entities${where} ORDER BY scope, name`).bind(...binds),
    db.prepare(`SELECT scope, entity_name, content FROM observations${where} ORDER BY id`).bind(...binds),
    db.prepare(`SELECT scope, from_name, to_name, relation_type FROM relations${where} ORDER BY scope, from_name, to_name`).bind(...binds),
  ]);

  const entities = new Map<string, GraphEntity>();
  for (const row of (entitiesRes.results ?? []) as { scope: Scope; name: string; entity_type: string }[]) {
    entities.set(`${row.scope}\u0000${row.name}`, {
      name: row.name,
      entityType: row.entity_type,
      observations: [],
      scope: row.scope,
    });
  }
  for (const row of (observationsRes.results ?? []) as { scope: Scope; entity_name: string; content: string }[]) {
    entities.get(`${row.scope}\u0000${row.entity_name}`)?.observations.push(row.content);
  }
  const relations: GraphRelation[] = [];
  for (const row of (relationsRes.results ?? []) as {
    scope: Scope;
    from_name: string;
    to_name: string;
    relation_type: string;
  }[]) {
    relations.push({ from: row.from_name, to: row.to_name, relationType: row.relation_type, scope: row.scope });
  }
  return { entities: [...entities.values()], relations };
}

export async function createEntities(db: D1Database, scope: Scope, input: EntityInput[]): Promise<GraphEntity[]> {
  const merged = new Map<string, { entityType: string; observations: Set<string> }>();
  for (const entity of input) {
    const name = entity.name?.trim();
    if (!name) continue;
    const current = merged.get(name) ?? { entityType: "entity", observations: new Set<string>() };
    if (entity.entityType?.trim()) current.entityType = entity.entityType.trim();
    for (const obs of entity.observations ?? []) {
      if (typeof obs === "string" && obs.trim() !== "") current.observations.add(obs);
    }
    merged.set(name, current);
  }

  const existingRes = await db.prepare("SELECT name FROM entities WHERE scope = ?").bind(scope).all<{ name: string }>();
  const existing = new Set((existingRes.results ?? []).map((r) => r.name));
  const now = iso();
  const statements: D1PreparedStatement[] = [];
  const created: GraphEntity[] = [];

  for (const [name, entity] of merged) {
    if (existing.has(name)) continue;
    statements.push(
      db
        .prepare("INSERT OR IGNORE INTO entities (scope, name, entity_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
        .bind(scope, name, entity.entityType, now, now),
    );
    for (const obs of entity.observations) {
      statements.push(
        db
          .prepare("INSERT OR IGNORE INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)")
          .bind(scope, name, obs, now),
      );
    }
    created.push({ name, entityType: entity.entityType, observations: [...entity.observations], scope });
  }

  if (statements.length > 0) await db.batch(statements);
  return created;
}

export async function addObservations(
  db: D1Database,
  scope: Scope,
  input: { entityName: string; contents: string[] }[],
): Promise<{ entityName: string; addedObservations: string[] }[]> {
  const [entitiesRes, observationsRes] = await db.batch([
    db.prepare("SELECT name FROM entities WHERE scope = ?").bind(scope),
    db.prepare("SELECT entity_name, content FROM observations WHERE scope = ?").bind(scope),
  ]);
  const entityExists = new Set(((entitiesRes.results ?? []) as { name: string }[]).map((r) => r.name));
  const currentObs = new Map<string, Set<string>>();
  for (const row of (observationsRes.results ?? []) as { entity_name: string; content: string }[]) {
    let set = currentObs.get(row.entity_name);
    if (!set) currentObs.set(row.entity_name, (set = new Set()));
    set.add(row.content);
  }

  const now = iso();
  const statements: D1PreparedStatement[] = [];
  const results: { entityName: string; addedObservations: string[] }[] = [];
  const touched = new Set<string>();

  for (const item of input) {
    const entityName = item.entityName?.trim();
    if (!entityName || !entityExists.has(entityName)) continue;
    const existing = currentObs.get(entityName) ?? new Set<string>();
    const added: string[] = [];
    for (const content of item.contents ?? []) {
      if (typeof content !== "string" || content.trim() === "" || existing.has(content)) continue;
      existing.add(content);
      added.push(content);
      statements.push(
        db
          .prepare("INSERT OR IGNORE INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)")
          .bind(scope, entityName, content, now),
      );
    }
    currentObs.set(entityName, existing);
    if (added.length > 0) touched.add(entityName);
    results.push({ entityName, addedObservations: added });
  }

  for (const entityName of touched) {
    statements.push(
      db.prepare("UPDATE entities SET updated_at = ? WHERE scope = ? AND name = ?").bind(now, scope, entityName),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return results;
}

export async function deleteEntities(db: D1Database, scope: Scope, names: string[]): Promise<string[]> {
  const unique = [...new Set(names.map((n) => n?.trim()).filter((n): n is string => !!n))];
  const statements: D1PreparedStatement[] = [];
  for (const name of unique) {
    statements.push(
      db.prepare("DELETE FROM relations WHERE scope = ? AND (from_name = ? OR to_name = ?)").bind(scope, name, name),
      db.prepare("DELETE FROM observations WHERE scope = ? AND entity_name = ?").bind(scope, name),
      db.prepare("DELETE FROM entities WHERE scope = ? AND name = ?").bind(scope, name),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return unique;
}

export async function deleteObservations(
  db: D1Database,
  scope: Scope,
  deletions: { entityName: string; observations: string[] }[],
): Promise<string[]> {
  const statements: D1PreparedStatement[] = [];
  const touched = new Set<string>();
  const now = iso();
  for (const deletion of deletions) {
    const entityName = deletion.entityName?.trim();
    if (!entityName) continue;
    for (const content of deletion.observations ?? []) {
      statements.push(
        db
          .prepare("DELETE FROM observations WHERE scope = ? AND entity_name = ? AND content = ?")
          .bind(scope, entityName, content),
      );
      touched.add(entityName);
    }
  }
  for (const entityName of touched) {
    statements.push(
      db.prepare("UPDATE entities SET updated_at = ? WHERE scope = ? AND name = ?").bind(now, scope, entityName),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return [...touched];
}

export async function createRelations(db: D1Database, scope: Scope, input: RelationInput[]): Promise<GraphRelation[]> {
  const merged = new Map<string, RelationInput>();
  for (const rel of input) {
    const from = rel.from?.trim();
    const to = rel.to?.trim();
    const relationType = rel.relationType?.trim();
    if (!from || !to || !relationType) continue;
    merged.set(`${from}\u0000${to}\u0000${relationType}`, { from, to, relationType });
  }

  const [entitiesRes, relationsRes] = await db.batch([
    db.prepare("SELECT name FROM entities WHERE scope = ?").bind(scope),
    db.prepare("SELECT from_name, to_name, relation_type FROM relations WHERE scope = ?").bind(scope),
  ]);
  const entityNames = new Set(((entitiesRes.results ?? []) as { name: string }[]).map((r) => r.name));
  const existing = new Set(
    ((relationsRes.results ?? []) as { from_name: string; to_name: string; relation_type: string }[]).map(
      (r) => `${r.from_name}\u0000${r.to_name}\u0000${r.relation_type}`,
    ),
  );
  const now = iso();
  const statements: D1PreparedStatement[] = [];
  const created: GraphRelation[] = [];

  for (const [key, rel] of merged) {
    if (!entityNames.has(rel.from) || !entityNames.has(rel.to) || existing.has(key)) continue;
    statements.push(
      db
        .prepare(
          "INSERT OR IGNORE INTO relations (scope, from_name, to_name, relation_type, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(scope, rel.from, rel.to, rel.relationType, now),
    );
    created.push({ ...rel, scope });
  }
  if (statements.length > 0) await db.batch(statements);
  return created;
}

export async function deleteRelations(db: D1Database, scope: Scope, input: RelationInput[]): Promise<number> {
  const unique = new Map<string, RelationInput>();
  for (const rel of input) {
    const from = rel.from?.trim();
    const to = rel.to?.trim();
    const relationType = rel.relationType?.trim();
    if (!from || !to || !relationType) continue;
    unique.set(`${from}\u0000${to}\u0000${relationType}`, { from, to, relationType });
  }
  const statements = [...unique.values()].map((rel) =>
    db
      .prepare("DELETE FROM relations WHERE scope = ? AND from_name = ? AND to_name = ? AND relation_type = ?")
      .bind(scope, rel.from, rel.to, rel.relationType),
  );
  if (statements.length > 0) await db.batch(statements);
  return unique.size;
}

export async function searchNodes(db: D1Database, scope: Scope | undefined, query: string): Promise<Graph> {
  const trimmed = query.trim();
  if (!trimmed) return readGraph(db, scope);
  const pattern = `%${escapeLike(trimmed)}%`;
  const scopeClause = scope ? " AND e.scope = ?" : "";
  const bindings: unknown[] = [pattern, pattern, pattern, pattern];
  if (scope) bindings.push(scope);
  const res = await db
    .prepare(
      `SELECT DISTINCT e.scope, e.name FROM entities e
       WHERE (
         lower(e.name) LIKE ? ESCAPE '\\' OR lower(e.entity_type) LIKE ? ESCAPE '\\'
         OR EXISTS (
           SELECT 1 FROM observations o
           WHERE o.scope = e.scope AND o.entity_name = e.name AND lower(o.content) LIKE ? ESCAPE '\\'
         )
         OR EXISTS (
           SELECT 1 FROM relations r
           WHERE r.scope = e.scope AND (r.from_name = e.name OR r.to_name = e.name)
             AND lower(r.relation_type) LIKE ? ESCAPE '\\'
         )
       )${scopeClause}`,
    )
    .bind(...bindings)
    .all<{ scope: Scope; name: string }>();
  const matched = new Set((res.results ?? []).map((r) => `${r.scope}\u0000${r.name}`));
  if (matched.size === 0) return { entities: [], relations: [] };
  const graph = await readGraph(db, scope);
  const entities = graph.entities.filter((e) => matched.has(`${e.scope}\u0000${e.name}`));
  const kept = new Set(entities.map((e) => `${e.scope}\u0000${e.name}`));
  const relations = graph.relations.filter(
    (r) => kept.has(`${r.scope}\u0000${r.from}`) && kept.has(`${r.scope}\u0000${r.to}`),
  );
  return { entities, relations };
}

export async function openNodes(db: D1Database, scope: Scope | undefined, names: string[]): Promise<Graph> {
  const wanted = new Set(names.map((n) => n?.trim()).filter((n): n is string => !!n));
  if (wanted.size === 0) return { entities: [], relations: [] };
  const graph = await readGraph(db, scope);
  const entities = graph.entities.filter((e) => wanted.has(e.name));
  const kept = new Set(entities.map((e) => `${e.scope}\u0000${e.name}`));
  const relations = graph.relations.filter(
    (r) => kept.has(`${r.scope}\u0000${r.from}`) && kept.has(`${r.scope}\u0000${r.to}`),
  );
  return { entities, relations };
}

export function toJsonl(graph: Graph): string {
  const lines: string[] = [];
  for (const entity of graph.entities) {
    lines.push(
      JSON.stringify({
        type: "entity",
        name: entity.name,
        entityType: entity.entityType,
        observations: entity.observations,
      }),
    );
  }
  for (const relation of graph.relations) {
    lines.push(
      JSON.stringify({
        type: "relation",
        from: relation.from,
        to: relation.to,
        relationType: relation.relationType,
      }),
    );
  }
  return lines.join("\n");
}

export async function importJsonl(
  db: D1Database,
  scope: Scope,
  jsonl: string,
  mode: "merge" | "replace",
): Promise<{ entities: number; observations: number; relations: number; skippedLines: number }> {
  const entities = new Map<string, { entityType: string; observations: Set<string> }>();
  const relations: RelationInput[] = [];
  let skippedLines = 0;

  for (const rawLine of jsonl.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      skippedLines++;
      continue;
    }
    if (!parsed || typeof parsed !== "object") {
      skippedLines++;
      continue;
    }
    const record = parsed as Record<string, unknown>;
    if (record.type === "entity") {
      const name = typeof record.name === "string" ? record.name.trim() : "";
      const entityType = typeof record.entityType === "string" ? record.entityType.trim() : "";
      if (!name) {
        skippedLines++;
        continue;
      }
      const current = entities.get(name) ?? { entityType: entityType || "entity", observations: new Set<string>() };
      if (entityType) current.entityType = entityType;
      if (Array.isArray(record.observations)) {
        for (const obs of record.observations) {
          if (typeof obs === "string" && obs.trim() !== "") current.observations.add(obs);
        }
      }
      entities.set(name, current);
    } else if (record.type === "relation") {
      const from = typeof record.from === "string" ? record.from.trim() : "";
      const to = typeof record.to === "string" ? record.to.trim() : "";
      const relationType = typeof record.relationType === "string" ? record.relationType.trim() : "";
      if (!from || !to || !relationType) {
        skippedLines++;
        continue;
      }
      relations.push({ from, to, relationType });
    } else {
      skippedLines++;
    }
  }

  const now = iso();
  const statements: D1PreparedStatement[] = [];
  if (mode === "replace") {
    statements.push(
      db.prepare("DELETE FROM relations WHERE scope = ?").bind(scope),
      db.prepare("DELETE FROM observations WHERE scope = ?").bind(scope),
      db.prepare("DELETE FROM entities WHERE scope = ?").bind(scope),
    );
  }

  let observationCount = 0;
  for (const [name, entity] of entities) {
    statements.push(
      db
        .prepare(
          `INSERT INTO entities (scope, name, entity_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(scope, name) DO UPDATE SET entity_type = excluded.entity_type, updated_at = excluded.updated_at`,
        )
        .bind(scope, name, entity.entityType, now, now),
    );
    for (const obs of entity.observations) {
      observationCount++;
      statements.push(
        db
          .prepare("INSERT OR IGNORE INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)")
          .bind(scope, name, obs, now),
      );
    }
  }

  const uniqueRelations = new Map<string, RelationInput>();
  for (const rel of relations) {
    uniqueRelations.set(`${rel.from}\u0000${rel.to}\u0000${rel.relationType}`, rel);
  }
  for (const rel of uniqueRelations.values()) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO relations (scope, from_name, to_name, relation_type, created_at)
           SELECT ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM entities WHERE scope = ? AND name = ?)
             AND EXISTS (SELECT 1 FROM entities WHERE scope = ? AND name = ?)`,
        )
        .bind(scope, rel.from, rel.to, rel.relationType, now, scope, rel.from, scope, rel.to),
    );
  }

  if (statements.length > 0) await db.batch(statements);
  return {
    entities: entities.size,
    observations: observationCount,
    relations: uniqueRelations.size,
    skippedLines,
  };
}
