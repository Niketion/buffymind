import type { Scope } from "../db";
import type { ObservationRecord } from "./types";

export interface KeywordRow {
  id: number;
  scope: Scope;
  entity_name: string;
  entity_type: string;
  content: string;
  bm25_score: number;
}

export interface VectorStateRecord {
  vectorId: string;
  model: string;
  dimensions: number;
  schemaVersion: string;
  contentHash: string;
}

export interface ObservationWithVectorState extends ObservationRecord {
  vectorState: VectorStateRecord | null;
}

/**
 * Persistence boundary for search. Search logic does not build SQL directly.
 */
export async function queryKeywordIndex(
  db: D1Database,
  matchExpression: string,
  scope: Scope | undefined,
  limit: number,
): Promise<KeywordRow[]> {
  const scopeClause = scope ? " AND o.scope = ?" : "";
  const bindings: unknown[] = [matchExpression];
  if (scope) bindings.push(scope);
  bindings.push(limit);

  const result = await db
    .prepare(
      `SELECT o.id, o.scope, o.entity_name, e.entity_type, o.content,
              bm25(observations_fts) AS bm25_score
       FROM observations_fts
       JOIN observations o ON o.id = observations_fts.rowid
       JOIN entities e ON e.scope = o.scope AND e.name = o.entity_name
       WHERE observations_fts MATCH ?${scopeClause}
       ORDER BY bm25_score ASC, o.id ASC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<KeywordRow>();

  return (result.results ?? []).map((row) => ({
    ...row,
    bm25_score: Number(row.bm25_score),
  }));
}

export async function fetchObservationsByIds(
  db: D1Database,
  ids: number[],
): Promise<Map<number, ObservationWithVectorState>> {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const records = new Map<number, ObservationWithVectorState>();
  const chunkSize = 90;

  for (let offset = 0; offset < unique.length; offset += chunkSize) {
    const chunk = unique.slice(offset, offset + chunkSize);
    const placeholders = chunk.map(() => "?").join(", ");
    const result = await db
      .prepare(
        `SELECT o.id, o.scope, o.entity_name, e.entity_type, o.content,
                v.vector_id, v.model AS vector_model, v.dimensions AS vector_dimensions,
                v.schema_version AS vector_schema_version, v.content_hash AS vector_content_hash
         FROM observations o
         JOIN entities e ON e.scope = o.scope AND e.name = o.entity_name
         LEFT JOIN observation_vectors v ON v.observation_id = o.id
         WHERE o.id IN (${placeholders})`,
      )
      .bind(...chunk)
      .all<{
        id: number;
        scope: Scope;
        entity_name: string;
        entity_type: string;
        content: string;
        vector_id: string | null;
        vector_model: string | null;
        vector_dimensions: number | null;
        vector_schema_version: string | null;
        vector_content_hash: string | null;
      }>();

    for (const row of result.results ?? []) {
      records.set(row.id, {
        observationId: row.id,
        scope: row.scope,
        entityName: row.entity_name,
        entityType: row.entity_type,
        content: row.content,
        vectorState:
          row.vector_id !== null &&
          row.vector_model !== null &&
          row.vector_dimensions !== null &&
          row.vector_schema_version !== null &&
          row.vector_content_hash !== null
            ? {
                vectorId: row.vector_id,
                model: row.vector_model,
                dimensions: Number(row.vector_dimensions),
                schemaVersion: row.vector_schema_version,
                contentHash: row.vector_content_hash,
              }
            : null,
      });
    }
  }
  return records;
}
