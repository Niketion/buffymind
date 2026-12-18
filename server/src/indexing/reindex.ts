import type { Scope } from "../db";
import { DEFAULT_VISIBILITY_WINDOW_MS, type AppConfig } from "../config";
import { EMBEDDING_SCHEMA_VERSION } from "../embeddings/provider";
import { safeErrorMessage } from "../util";

export type IndexState = "disabled" | "ready" | "indexing" | "retrying" | "degraded";

export interface IndexStatus {
  semantic: {
    enabled: boolean;
    bindingsPresent: boolean;
    minScore: number;
  };
  model: string;
  dimensions: number;
  schemaVersion: string;
  observations: number;
  /** Vectors whose upsert was accepted by Vectorize for the active model/schema. */
  indexed: number;
  /** Stored vector state from another model, dimension or embedding schema. */
  incompatibleVectors: number;
  /** Recently indexed vectors inside the expected Vectorize visibility window. */
  pendingVisibility: number;
  pendingUpserts: number;
  retryingUpserts: number;
  exhaustedUpserts: number;
  pendingDeletes: number;
  retryingDeletes: number;
  exhaustedDeletes: number;
  pendingTombstones: number;
  oldestPendingAgeSeconds: number | null;
  lastSyncAt: string | null;
  lastIndexedAt: string | null;
  lastError: string | null;
  state: IndexState;
}

type StatusConfig = Pick<
  AppConfig,
  | "semanticEnabled"
  | "semanticBindingsPresent"
  | "embeddingModel"
  | "embeddingDimensions"
  | "semanticMinScore"
> &
  Partial<Pick<AppConfig, "embeddingSchemaVersion" | "visibilityWindowMs">>;

async function count(db: D1Database, sql: string, bindings: unknown[] = []): Promise<number> {
  const statement = bindings.length > 0 ? db.prepare(sql).bind(...bindings) : db.prepare(sql);
  const result = await statement.all<{ n: number }>();
  return Number(result.results?.[0]?.n ?? 0);
}

/**
 * Monitoring snapshot for the semantic index. Returns counts, timestamps and a
 * sanitized last error message only; no memory content is included.
 */
export async function getIndexStatus(
  db: D1Database,
  config: StatusConfig,
  scope?: Scope,
  now: Date = new Date(),
): Promise<IndexStatus> {
  const schemaVersion = config.embeddingSchemaVersion ?? EMBEDDING_SCHEMA_VERSION;
  const visibilityWindowMs = config.visibilityWindowMs ?? DEFAULT_VISIBILITY_WINDOW_MS;
  const scopeClause = scope ? " AND scope = ?" : "";
  const whereScope = scope ? " WHERE scope = ?" : "";
  const scopeBindings = scope ? [scope] : [];
  const modelBindings = [config.embeddingModel, config.embeddingDimensions, schemaVersion];
  const visibilityThreshold = new Date(now.getTime() - visibilityWindowMs).toISOString();

  const [
    observations,
    indexed,
    incompatibleVectors,
    pendingVisibility,
    pendingUpserts,
    retryingUpserts,
    exhaustedUpserts,
    pendingDeletes,
    retryingDeletes,
    exhaustedDeletes,
    pendingTombstones,
    oldestPending,
    lastSync,
    lastIndexed,
    upsertError,
    deleteError,
  ] = await Promise.all([
    count(db, `SELECT COUNT(*) AS n FROM observations${whereScope}`, scopeBindings),
    count(
      db,
      `SELECT COUNT(*) AS n FROM observation_vectors
       WHERE model = ? AND dimensions = ? AND schema_version = ?${scopeClause}`,
      [...modelBindings, ...scopeBindings],
    ),
    count(
      db,
      `SELECT COUNT(*) AS n FROM observation_vectors
       WHERE (model != ? OR dimensions != ? OR schema_version != ?)${scopeClause}`,
      [...modelBindings, ...scopeBindings],
    ),
    visibilityWindowMs > 0
      ? count(
          db,
          `SELECT COUNT(*) AS n FROM observation_vectors
           WHERE model = ? AND dimensions = ? AND schema_version = ? AND indexed_at > ?${scopeClause}`,
          [...modelBindings, visibilityThreshold, ...scopeBindings],
        )
      : Promise.resolve(0),
    count(db, `SELECT COUNT(*) AS n FROM vector_outbox${whereScope}`, scopeBindings),
    count(
      db,
      `SELECT COUNT(*) AS n FROM vector_outbox WHERE attempts > 0${scopeClause}`,
      scopeBindings,
    ),
    count(
      db,
      `SELECT COUNT(*) AS n FROM vector_outbox WHERE exhausted_at IS NOT NULL${scopeClause}`,
      scopeBindings,
    ),
    count(db, `SELECT COUNT(*) AS n FROM vector_delete_queue${whereScope}`, scopeBindings),
    count(
      db,
      `SELECT COUNT(*) AS n FROM vector_delete_queue WHERE attempts > 0${scopeClause}`,
      scopeBindings,
    ),
    count(
      db,
      `SELECT COUNT(*) AS n FROM vector_delete_queue WHERE exhausted_at IS NOT NULL${scopeClause}`,
      scopeBindings,
    ),
    count(db, `SELECT COUNT(*) AS n FROM vector_tombstones${whereScope}`, scopeBindings),
    db
      .prepare(
        `SELECT MIN(ts) AS oldest FROM (
           SELECT created_at AS ts FROM vector_outbox WHERE 1 = 1${scopeClause}
           UNION ALL
           SELECT created_at AS ts FROM vector_delete_queue WHERE 1 = 1${scopeClause}
           UNION ALL
           SELECT created_at AS ts FROM vector_tombstones WHERE 1 = 1${scopeClause}
         )`,
      )
      .bind(...scopeBindings, ...scopeBindings, ...scopeBindings)
      .all<{ oldest: string | null }>(),
    db.prepare("SELECT value FROM index_meta WHERE key = 'last_sync_at'").all<{ value: string }>(),
    db
      .prepare(
        `SELECT MAX(indexed_at) AS ts FROM observation_vectors
         WHERE model = ? AND dimensions = ? AND schema_version = ?${scopeClause}`,
      )
      .bind(...modelBindings, ...scopeBindings)
      .all<{ ts: string | null }>(),
    db
      .prepare(
        `SELECT last_error FROM vector_outbox
         WHERE last_error IS NOT NULL${scopeClause}
         ORDER BY updated_at DESC LIMIT 1`,
      )
      .bind(...scopeBindings)
      .all<{ last_error: string | null }>(),
    db
      .prepare(
        `SELECT last_error FROM vector_delete_queue
         WHERE last_error IS NOT NULL${scopeClause}
         ORDER BY updated_at DESC LIMIT 1`,
      )
      .bind(...scopeBindings)
      .all<{ last_error: string | null }>(),
  ]);

  const lastError =
    (upsertError.results?.[0]?.last_error ?? null) ||
    (deleteError.results?.[0]?.last_error ?? null) ||
    null;

  const oldestIso = oldestPending.results?.[0]?.oldest ?? null;
  const oldestTime = oldestIso ? Date.parse(oldestIso) : Number.NaN;
  const oldestPendingAgeSeconds = Number.isFinite(oldestTime)
    ? Math.max(0, Math.floor((now.getTime() - oldestTime) / 1000))
    : null;

  let state: IndexState;
  if (!config.semanticEnabled) state = "disabled";
  else if (exhaustedUpserts > 0 || exhaustedDeletes > 0 || incompatibleVectors > 0) state = "degraded";
  else if (pendingUpserts > 0 || pendingDeletes > 0 || pendingTombstones > 0) {
    state = retryingUpserts > 0 || retryingDeletes > 0 ? "retrying" : "indexing";
  } else state = "ready";

  return {
    semantic: {
      enabled: config.semanticEnabled,
      bindingsPresent: config.semanticBindingsPresent,
      minScore: config.semanticMinScore,
    },
    model: config.embeddingModel,
    dimensions: config.embeddingDimensions,
    schemaVersion,
    observations,
    indexed,
    incompatibleVectors,
    pendingVisibility,
    pendingUpserts,
    retryingUpserts,
    exhaustedUpserts,
    pendingDeletes,
    retryingDeletes,
    exhaustedDeletes,
    pendingTombstones,
    oldestPendingAgeSeconds,
    lastSyncAt: lastSync.results?.[0]?.value ?? null,
    lastIndexedAt: lastIndexed.results?.[0]?.ts ?? null,
    lastError: lastError ? safeErrorMessage(lastError) : null,
    state,
  };
}

/**
 * Invalidates stored vector state for a scope (or all scopes) and enqueues every
 * observation for re-embedding. Memory rows in D1 are not modified.
 * Existing vector IDs are reused, so upserts overwrite vectors in place.
 */
export async function enqueueRebuildVectors(
  db: D1Database,
  options: { scope?: Scope; now?: Date } = {},
): Promise<void> {
  const nowIso = (options.now ?? new Date()).toISOString();
  const statements: D1PreparedStatement[] = [];

  if (options.scope) {
    statements.push(db.prepare("DELETE FROM observation_vectors WHERE scope = ?").bind(options.scope));
  } else {
    statements.push(db.prepare("DELETE FROM observation_vectors"));
  }

  const scopeClause = options.scope ? " AND scope = ?" : "";
  const bindings: unknown[] = [nowIso, nowIso];
  if (options.scope) bindings.push(options.scope);

  statements.push(
    db
      .prepare(
        `INSERT INTO vector_outbox
           (observation_id, scope, attempts, last_error, claim_token, locked_until, exhausted_at, created_at, updated_at)
         SELECT id, scope, 0, NULL, NULL, NULL, NULL, ?, ?
         FROM observations
         WHERE 1 = 1${scopeClause}
         ON CONFLICT(observation_id) DO UPDATE SET
           scope = excluded.scope,
           attempts = 0,
           last_error = NULL,
           claim_token = NULL,
           locked_until = NULL,
           exhausted_at = NULL,
           updated_at = excluded.updated_at`,
      )
      .bind(...bindings),
  );

  await db.batch(statements);
}

export async function getMetaValue(db: D1Database, key: string): Promise<string | null> {
  const res = await db.prepare("SELECT value FROM index_meta WHERE key = ?").bind(key).first<{ value: string }>();
  return res?.value ?? null;
}

export async function setMetaValue(
  db: D1Database,
  key: string,
  value: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO index_meta (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(key, value, now.toISOString())
    .run();
}

/**
 * Rate limiter for expensive rebuild operations. Returns allowed=false while
 * the cooldown for the scope is still active. The timestamp is written when a
 * slot is granted.
 */
export async function consumeRebuildSlot(
  db: D1Database,
  scope: Scope | undefined,
  cooldownMs: number,
  now: Date = new Date(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (cooldownMs <= 0) return { allowed: true, retryAfterSeconds: 0 };
  const nowIso = now.toISOString();
  const allKeys = [
    "last_rebuild:all",
    "last_rebuild:personal",
    "last_rebuild:professional",
    "last_rebuild:project",
  ];
  const scopeKey = scope ? `last_rebuild:${scope}` : null;
  // A scoped rebuild is blocked by the global slot and its own slot. A global
  // rebuild is blocked by any scope slot and writes the global slot plus all
  // scope slots, so global and scoped cooldowns stay coherent.
  const checkKeys = scope ? ["last_rebuild:all", scopeKey!] : allKeys;
  const writeKeys = scope ? [scopeKey!] : allKeys;
  const selectKeys = writeKeys
    .map((_, index) => (index === 0 ? "SELECT ? AS k" : "SELECT ?"))
    .join(" UNION ALL ");
  const sql = `
    INSERT INTO index_meta (key, value, updated_at)
    SELECT k, ?, ? FROM (${selectKeys})
    WHERE NOT EXISTS (
      SELECT 1 FROM index_meta
      WHERE key IN (${checkKeys.map(() => "?").join(", ")})
        AND julianday(value) IS NOT NULL
        AND (julianday(?) - julianday(value)) * 86400000.0 >= 0
        AND (julianday(?) - julianday(value)) * 86400000.0 < ?
    )
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at`;
  const result = await db
    .prepare(sql)
    .bind(nowIso, nowIso, ...writeKeys, ...checkKeys, nowIso, nowIso, cooldownMs)
    .run();
  if (Number(result.meta?.changes ?? 0) > 0) return { allowed: true, retryAfterSeconds: 0 };

  const current = await db
    .prepare(`SELECT key, value FROM index_meta WHERE key IN (${checkKeys.map(() => "?").join(", ")})`)
    .bind(...checkKeys)
    .all<{ key: string; value: string }>();
  let remainingMs = 0;
  for (const row of current.results ?? []) {
    const lastTime = Date.parse(row.value);
    if (!Number.isFinite(lastTime)) continue;
    const elapsed = now.getTime() - lastTime;
    if (elapsed >= 0 && elapsed < cooldownMs) {
      remainingMs = Math.max(remainingMs, cooldownMs - elapsed);
    }
  }
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((remainingMs || cooldownMs) / 1000)),
  };
}

/**
 * Bounded reconciliation of derived vector state against D1:
 * - orphan state rows (observation deleted or moved) are removed and their
 *   vector deletion is queued;
 * - state rows from another model/dimension/embedding schema are invalidated
 *   and their observations are re-enqueued for embedding.
 * The persistent queues remain the recovery mechanism. Returns counts only.
 */
export async function reconcileVectorState(
  db: D1Database,
  options: {
    model: string;
    dimensions: number;
    schemaVersion?: string;
    limit?: number;
    now?: Date;
  },
): Promise<{ orphansQueued: number; incompatibleEnqueued: number }> {
  const schemaVersion = options.schemaVersion ?? EMBEDDING_SCHEMA_VERSION;
  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 100)));
  const nowIso = (options.now ?? new Date()).toISOString();

  const orphanRes = await db
    .prepare(
      `SELECT v.observation_id AS observation_id, v.vector_id AS vector_id, v.scope AS scope
       FROM observation_vectors v
       LEFT JOIN observations o ON o.id = v.observation_id
       WHERE o.id IS NULL OR o.scope != v.scope
       LIMIT ?`,
    )
    .bind(limit)
    .all<{ observation_id: number; vector_id: string; scope: Scope }>();
  const orphans = orphanRes.results ?? [];

  const incompatibleRes = await db
    .prepare(
      `SELECT observation_id, scope FROM observation_vectors
       WHERE model != ? OR dimensions != ? OR schema_version != ?
       LIMIT ?`,
    )
    .bind(options.model, options.dimensions, schemaVersion, limit)
    .all<{ observation_id: number; scope: Scope }>();
  const incompatible = incompatibleRes.results ?? [];

  if (orphans.length > 0 || incompatible.length > 0) {
    const statements: D1PreparedStatement[] = [];
    for (const row of orphans) {
      statements.push(
        db.prepare("DELETE FROM observation_vectors WHERE observation_id = ?").bind(row.observation_id),
        db
          .prepare(
            `INSERT OR IGNORE INTO vector_delete_queue (vector_id, scope, created_at, updated_at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(row.vector_id, row.scope, nowIso, nowIso),
      );
    }
    for (const row of incompatible) {
      statements.push(
        db.prepare("DELETE FROM observation_vectors WHERE observation_id = ?").bind(row.observation_id),
        db
          .prepare(
            `INSERT INTO vector_outbox
               (observation_id, scope, attempts, last_error, claim_token, locked_until, exhausted_at, created_at, updated_at)
             SELECT id, scope, 0, NULL, NULL, NULL, NULL, ?, ?
             FROM observations WHERE id = ? AND scope = ?
             ON CONFLICT(observation_id) DO UPDATE SET
               scope = excluded.scope,
               attempts = 0,
               last_error = NULL,
               claim_token = NULL,
               locked_until = NULL,
               exhausted_at = NULL,
               updated_at = excluded.updated_at`,
          )
          .bind(nowIso, nowIso, row.observation_id, row.scope),
      );
    }
    await db.batch(statements);
  }

  return { orphansQueued: orphans.length, incompatibleEnqueued: incompatible.length };
}
