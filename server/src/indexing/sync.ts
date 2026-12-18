import type { Scope } from "../db";
import {
  EMBEDDING_SCHEMA_VERSION,
  buildObservationEmbeddingText,
  embeddingHashInput,
  validateEmbeddingVector,
  type EmbeddingProvider,
} from "../embeddings/provider";
import {
  observationVectorId,
  type VectorIndex,
  type VectorUpsertVector,
} from "../search/types";
import { safeErrorMessage, sha256Hex, withTimeout } from "../util";

export interface VectorSyncOptions {
  db: D1Database;
  vectorIndex: VectorIndex | null;
  embeddingProvider: EmbeddingProvider | null;
  model: string;
  dimensions: number;
  schemaVersion?: string;
  scope?: Scope;
  upsertLimit?: number;
  deleteLimit?: number;
  vectorTimeoutMs?: number;
  leaseMs?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  maxAttempts?: number;
  retryExhausted?: boolean;
  now?: () => Date;
}

export interface SyncSummary {
  enabled: boolean;
  upserts: number;
  upsertsSkipped: number;
  upsertsFailed: number;
  deletes: number;
  deletesFailed: number;
  pendingUpserts: number;
  pendingDeletes: number;
}

interface ClaimedDeleteRow {
  vector_id: string;
  scope: Scope;
  attempts: number;
}

interface ClaimedUpsertRow {
  observation_id: number;
  attempts: number;
  found_id: number | null;
  scope: Scope | null;
  entity_name: string | null;
  content: string | null;
  entity_type: string | null;
}

interface ExistingVectorState {
  observation_id: number;
  scope: Scope;
  vector_id: string;
  model: string;
  dimensions: number;
  schema_version: string;
  content_hash: string;
}

interface UpsertItem {
  observationId: number;
  scope: Scope;
  entityName: string;
  entityType: string;
  content: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * Exponential backoff with multiplicative jitter in [0.8, 1.0].
 * Jitter spreads retries of different rows and avoids synchronized retry storms.
 */
function retryDelayMs(attempts: number, baseMs: number, maxMs: number): number {
  const exponent = Math.min(Math.max(attempts - 1, 0), 10);
  const capped = Math.min(maxMs, baseMs * 2 ** exponent);
  const jitter = 0.8 + Math.random() * 0.2;
  return Math.max(0, Math.floor(capped * jitter));
}

async function countQueue(
  db: D1Database,
  table: "vector_outbox" | "vector_delete_queue",
  scope?: Scope,
): Promise<number> {
  const sql = `SELECT COUNT(*) AS n FROM ${table}${scope ? " WHERE scope = ?" : ""}`;
  const statement = scope ? db.prepare(sql).bind(scope) : db.prepare(sql);
  const result = await statement.all<{ n: number }>();
  return Number(result.results?.[0]?.n ?? 0);
}

async function releaseExhaustedRows(
  db: D1Database,
  table: "vector_outbox" | "vector_delete_queue",
  scope: Scope | undefined,
  nowIso: string,
): Promise<void> {
  const scopeClause = scope ? " AND scope = ?" : "";
  const bindings: unknown[] = [nowIso];
  if (scope) bindings.push(scope);
  await db
    .prepare(
      `UPDATE ${table}
       SET exhausted_at = NULL, attempts = 0, last_error = NULL, claim_token = NULL, locked_until = NULL, updated_at = ?
       WHERE exhausted_at IS NOT NULL${scopeClause}`,
    )
    .bind(...bindings)
    .run();
}

function failureStatements(
  db: D1Database,
  table: "vector_outbox" | "vector_delete_queue",
  keyColumn: "observation_id" | "vector_id",
  rows: { key: string | number; attempts: number }[],
  claimToken: string,
  message: string,
  failDate: Date,
  options: { retryBaseMs: number; retryMaxMs: number; maxAttempts: number },
): D1PreparedStatement[] {
  const failIso = failDate.toISOString();
  return rows.map((row) => {
    const attempts = Number(row.attempts) + 1;
    if (attempts >= options.maxAttempts) {
      return db
        .prepare(
          `UPDATE ${table}
           SET claim_token = NULL, locked_until = NULL, attempts = ?, last_error = ?, exhausted_at = ?, updated_at = ?
           WHERE ${keyColumn} = ? AND claim_token = ?`,
        )
        .bind(attempts, message, failIso, failIso, row.key, claimToken);
    }
    const retryAt = new Date(
      failDate.getTime() + retryDelayMs(attempts, options.retryBaseMs, options.retryMaxMs),
    ).toISOString();
    return db
      .prepare(
        `UPDATE ${table}
         SET claim_token = NULL, locked_until = ?, attempts = ?, last_error = ?, updated_at = ?
         WHERE ${keyColumn} = ? AND claim_token = ?`,
      )
      .bind(retryAt, attempts, message, failIso, row.key, claimToken);
  });
}

async function processDeletes(
  db: D1Database,
  vectorIndex: VectorIndex,
  options: Required<
    Pick<VectorSyncOptions, "now" | "leaseMs" | "deleteLimit" | "retryBaseMs" | "retryMaxMs" | "vectorTimeoutMs" | "maxAttempts">
  > & {
    scope?: Scope;
  },
): Promise<{ processed: number; failed: number }> {
  const claimDate = options.now();
  const nowIso = claimDate.toISOString();
  const claimToken = crypto.randomUUID();
  const leaseIso = new Date(claimDate.getTime() + options.leaseMs).toISOString();
  const scopeClause = options.scope ? " AND scope = ?" : "";
  const claimBindings: unknown[] = [claimToken, leaseIso, nowIso];
  if (options.scope) claimBindings.push(options.scope);
  claimBindings.push(options.deleteLimit);

  const [, selected] = await db.batch([
    db
      .prepare(
        `UPDATE vector_delete_queue
         SET claim_token = ?, locked_until = ?
         WHERE vector_id IN (
           SELECT vector_id FROM vector_delete_queue
           WHERE exhausted_at IS NULL AND (locked_until IS NULL OR locked_until <= ?)${scopeClause}
           ORDER BY vector_id
           LIMIT ?
         )`,
      )
      .bind(...claimBindings),
    db
      .prepare("SELECT vector_id, scope, attempts FROM vector_delete_queue WHERE claim_token = ?")
      .bind(claimToken),
  ]);

  const rows = ((selected.results ?? []) as ClaimedDeleteRow[]).map((row) => ({
    ...row,
    key: row.vector_id,
  }));
  if (rows.length === 0) return { processed: 0, failed: 0 };

  try {
    await withTimeout(
      Promise.resolve(vectorIndex.deleteByIds(rows.map((row) => row.vector_id))),
      options.vectorTimeoutMs,
      "Vectorize delete",
    );
    await db.prepare("DELETE FROM vector_delete_queue WHERE claim_token = ?").bind(claimToken).run();
    return { processed: rows.length, failed: 0 };
  } catch (error) {
    const message = safeErrorMessage(error, "Vector delete failed");
    const failDate = options.now();
    const statements = failureStatements(
      db,
      "vector_delete_queue",
      "vector_id",
      rows,
      claimToken,
      message,
      failDate,
      options,
    );
    await db.batch(statements);
    return { processed: 0, failed: rows.length };
  }
}

async function processUpserts(
  db: D1Database,
  vectorIndex: VectorIndex,
  embeddingProvider: EmbeddingProvider,
  options: Required<
    Pick<
      VectorSyncOptions,
      "now" | "leaseMs" | "upsertLimit" | "retryBaseMs" | "retryMaxMs" | "vectorTimeoutMs" | "maxAttempts"
    >
  > & {
    model: string;
    dimensions: number;
    schemaVersion: string;
    scope?: Scope;
  },
): Promise<{ indexed: number; skipped: number; failed: number }> {
  const claimDate = options.now();
  const nowIso = claimDate.toISOString();
  const claimToken = crypto.randomUUID();
  const leaseIso = new Date(claimDate.getTime() + options.leaseMs).toISOString();
  const scopeClause = options.scope ? " AND scope = ?" : "";
  const claimBindings: unknown[] = [claimToken, leaseIso, nowIso];
  if (options.scope) claimBindings.push(options.scope);
  claimBindings.push(options.upsertLimit);

  const [, selected] = await db.batch([
    db
      .prepare(
        `UPDATE vector_outbox
         SET claim_token = ?, locked_until = ?
         WHERE observation_id IN (
           SELECT observation_id FROM vector_outbox
           WHERE exhausted_at IS NULL AND (locked_until IS NULL OR locked_until <= ?)${scopeClause}
           ORDER BY observation_id
           LIMIT ?
         )`,
      )
      .bind(...claimBindings),
    db
      .prepare(
        `SELECT q.observation_id AS observation_id,
                q.attempts AS attempts,
                o.id AS found_id,
                o.scope AS scope,
                o.entity_name AS entity_name,
                o.content AS content,
                e.entity_type AS entity_type
         FROM vector_outbox q
         LEFT JOIN observations o ON o.id = q.observation_id
         LEFT JOIN entities e ON e.scope = o.scope AND e.name = o.entity_name
         WHERE q.claim_token = ?
         ORDER BY q.observation_id`,
      )
      .bind(claimToken),
  ]);

  const rows = (selected.results ?? []) as ClaimedUpsertRow[];
  if (rows.length === 0) return { indexed: 0, skipped: 0, failed: 0 };

  const items: UpsertItem[] = [];
  for (const row of rows) {
    if (
      row.found_id === null ||
      !row.scope ||
      row.entity_name === null ||
      row.content === null
    ) {
      // Observation no longer exists; remove the stale outbox entry later.
      continue;
    }
    if (options.scope && row.scope !== options.scope) continue;
    items.push({
      observationId: Number(row.observation_id),
      scope: row.scope,
      entityName: row.entity_name,
      entityType: row.entity_type ?? "entity",
      content: row.content,
    });
  }

  // Existing state avoids redundant re-embeddings for an already up-to-date vector.
  const stateById = new Map<number, ExistingVectorState>();
  const ids = items.map((item) => item.observationId);
  for (let offset = 0; offset < ids.length; offset += 90) {
    const chunk = ids.slice(offset, offset + 90);
    const placeholders = chunk.map(() => "?").join(", ");
    const res = await db
      .prepare(
        `SELECT observation_id, scope, vector_id, model, dimensions, schema_version, content_hash
         FROM observation_vectors
         WHERE observation_id IN (${placeholders})`,
      )
      .bind(...chunk)
      .all<ExistingVectorState>();
    for (const state of res.results ?? []) stateById.set(Number(state.observation_id), state);
  }

  const hashed = await Promise.all(
    items.map(async (item) => {
      const text = buildObservationEmbeddingText(item.entityName, item.entityType, item.content);
      const contentHash = await sha256Hex(embeddingHashInput(text, options.schemaVersion));
      return { item, text, contentHash };
    }),
  );

  const pending: { item: UpsertItem; contentHash: string }[] = [];
  for (const entry of hashed) {
    const state = stateById.get(entry.item.observationId);
    const upToDate =
      state &&
      state.scope === entry.item.scope &&
      state.model === options.model &&
      Number(state.dimensions) === options.dimensions &&
      state.schema_version === options.schemaVersion &&
      state.content_hash === entry.contentHash &&
      state.vector_id === observationVectorId(entry.item.observationId);
    if (!upToDate) pending.push({ item: entry.item, contentHash: entry.contentHash });
  }

  const skippedCount = rows.length - pending.length;

  if (pending.length === 0) {
    await db.prepare("DELETE FROM vector_outbox WHERE claim_token = ?").bind(claimToken).run();
    return { indexed: 0, skipped: skippedCount, failed: 0 };
  }

  // One embedding call per unique embedding text in the batch.
  const uniqueByHash = new Map<string, { text: string; hash: string }>();
  for (const entry of hashed) {
    if (!pending.some((pendingEntry) => pendingEntry.item.observationId === entry.item.observationId)) {
      continue;
    }
    if (!uniqueByHash.has(entry.contentHash)) {
      uniqueByHash.set(entry.contentHash, { text: entry.text, hash: entry.contentHash });
    }
  }
  const uniqueTexts = [...uniqueByHash.values()].map((entry) => entry.text);

  try {
    const vectors = await embeddingProvider.embed(uniqueTexts);
    if (!Array.isArray(vectors) || vectors.length !== uniqueTexts.length) {
      throw new Error("Embedding provider returned an unexpected number of vectors");
    }
    const hashKeys = [...uniqueByHash.keys()];
    const vectorByHash = new Map<string, number[]>();
    hashKeys.forEach((hash, index) => {
      const vector = vectors[index];
      if (!validateEmbeddingVector(vector, options.dimensions)) {
        throw new Error("Embedding provider returned an invalid vector");
      }
      vectorByHash.set(hash, vector);
    });

    const payload: VectorUpsertVector[] = pending.map((entry) => {
      const values = vectorByHash.get(entry.contentHash);
      if (!values) throw new Error("Missing embedding for observation");
      return {
        id: observationVectorId(entry.item.observationId),
        values,
        namespace: entry.item.scope,
        metadata: {
          observationId: entry.item.observationId,
          scope: entry.item.scope,
          model: options.model,
          contentHash: entry.contentHash,
        },
      };
    });

    try {
      await withTimeout(
        Promise.resolve(vectorIndex.upsert(payload)),
        options.vectorTimeoutMs,
        "Vectorize upsert",
      );
    } catch (error) {
      throw new Error(safeErrorMessage(error, "Vectorize upsert failed"));
    }

    // After the asynchronous Vectorize upsert is accepted, verify in D1 which
    // observations still exist and which rows still belong to our claim.
    // - Deleted observation: its vector deletion may have run while our upsert
    //   was in flight; re-enqueue it so no orphan remains.
    // - Changed observation or expired/reassigned lease: the upsert may have
    //   written an outdated vector after a newer one. Invalidate the derived
    //   state and re-enqueue the current observation; a later sync overwrites
    //   the stale vector. Search rejects the vector in the meantime because
    //   the content hash no longer matches D1.
    const pendingIds = pending.map((entry) => entry.item.observationId);
    const currentIds = new Set<number>();
    const currentClaims = new Map<number, string | null>();
    for (let offset = 0; offset < pendingIds.length; offset += 90) {
      const chunk = pendingIds.slice(offset, offset + 90);
      const placeholders = chunk.map(() => "?").join(", ");
      const res = await db
        .prepare(`SELECT id FROM observations WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ id: number }>();
      for (const row of res.results ?? []) currentIds.add(Number(row.id));
      const claims = await db
        .prepare(`SELECT observation_id, claim_token FROM vector_outbox WHERE observation_id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ observation_id: number; claim_token: string | null }>();
      for (const row of claims.results ?? []) {
        currentClaims.set(Number(row.observation_id), row.claim_token ?? null);
      }
    }

    const indexedAt = options.now().toISOString();
    const statements: D1PreparedStatement[] = [];
    for (const entry of pending) {
      const observationId = entry.item.observationId;
      if (!currentIds.has(observationId)) {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO vector_delete_queue (vector_id, scope, created_at, updated_at)
               VALUES (?, ?, ?, ?)`,
            )
            .bind(observationVectorId(observationId), entry.item.scope, indexedAt, indexedAt),
        );
        continue;
      }
      if (currentClaims.get(observationId) === claimToken) {
        statements.push(
          db
            .prepare(
              `INSERT INTO observation_vectors
                 (observation_id, scope, vector_id, model, dimensions, content_hash, schema_version, indexed_at)
               SELECT ?, ?, ?, ?, ?, ?, ?, ?
               WHERE EXISTS (
                 SELECT 1 FROM observations o WHERE o.id = ? AND o.scope = ?
               )
               AND EXISTS (
                 SELECT 1 FROM vector_outbox q WHERE q.observation_id = ? AND q.claim_token = ?
               )
               ON CONFLICT(observation_id) DO UPDATE SET
                 scope = excluded.scope,
                 vector_id = excluded.vector_id,
                 model = excluded.model,
                 dimensions = excluded.dimensions,
                 content_hash = excluded.content_hash,
                 schema_version = excluded.schema_version,
                 indexed_at = excluded.indexed_at`,
            )
            .bind(
              observationId,
              entry.item.scope,
              observationVectorId(observationId),
              options.model,
              options.dimensions,
              entry.contentHash,
              options.schemaVersion,
              indexedAt,
              observationId,
              entry.item.scope,
              observationId,
              claimToken,
            ),
        );
      } else {
        // Claim lost during embedding (content updated, lease expired, or
        // rebuild/reset). Fence our stale upsert and require a fresh sync.
        statements.push(
          db.prepare("DELETE FROM observation_vectors WHERE observation_id = ?").bind(observationId),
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
            .bind(indexedAt, indexedAt, observationId, entry.item.scope),
        );
      }
    }
    statements.push(
      db.prepare("DELETE FROM vector_outbox WHERE claim_token = ?").bind(claimToken),
    );
    await db.batch(statements);
    return { indexed: pending.length, skipped: skippedCount, failed: 0 };
  } catch (error) {
    const message = safeErrorMessage(error, "Vector sync failed");
    const failDate = options.now();
    const statements = failureStatements(
      db,
      "vector_outbox",
      "observation_id",
      rows.map((row) => ({ key: row.observation_id, attempts: row.attempts })),
      claimToken,
      message,
      failDate,
      options,
    );
    await db.batch(statements);
    return { indexed: 0, skipped: 0, failed: rows.length };
  }
}

/**
 * Processes bounded batches of the persistent vector sync queues.
 * Safe to call repeatedly: claims use leases, operations are idempotent,
 * failures retry with exponential backoff and jitter, and rows that reach the
 * attempt limit are marked exhausted (kept in D1, never silently dropped).
 * When Vectorize or Workers AI is unavailable, callers keep the queues intact
 * and memory writes still succeed.
 */
export async function processVectorSync(options: VectorSyncOptions): Promise<SyncSummary> {
  const now = options.now ?? (() => new Date());
  const upsertLimit = clamp(options.upsertLimit ?? 10, 1, 100);
  const deleteLimit = clamp(options.deleteLimit ?? 100, 1, 1000);
  const vectorTimeoutMs = options.vectorTimeoutMs ?? 5000;
  const leaseMs = options.leaseMs ?? 60_000;
  const retryBaseMs = options.retryBaseMs ?? 30_000;
  const retryMaxMs = options.retryMaxMs ?? 15 * 60_000;
  const maxAttempts = clamp(options.maxAttempts ?? 8, 1, 50);
  const schemaVersion = options.schemaVersion ?? EMBEDDING_SCHEMA_VERSION;

  const enabled = Boolean(options.vectorIndex && options.embeddingProvider);
  const summary: SyncSummary = {
    enabled,
    upserts: 0,
    upsertsSkipped: 0,
    upsertsFailed: 0,
    deletes: 0,
    deletesFailed: 0,
    pendingUpserts: 0,
    pendingDeletes: 0,
  };

  if (enabled && options.vectorIndex && options.embeddingProvider) {
    if (options.retryExhausted) {
      const nowIso = now().toISOString();
      await releaseExhaustedRows(options.db, "vector_outbox", options.scope, nowIso);
      await releaseExhaustedRows(options.db, "vector_delete_queue", options.scope, nowIso);
    }

    const deletes = await processDeletes(options.db, options.vectorIndex, {
      now,
      leaseMs,
      deleteLimit,
      retryBaseMs,
      retryMaxMs,
      vectorTimeoutMs,
      maxAttempts,
      ...(options.scope ? { scope: options.scope } : {}),
    });
    summary.deletes = deletes.processed;
    summary.deletesFailed = deletes.failed;

    const upserts = await processUpserts(options.db, options.vectorIndex, options.embeddingProvider, {
      now,
      leaseMs,
      upsertLimit,
      retryBaseMs,
      retryMaxMs,
      vectorTimeoutMs,
      maxAttempts,
      model: options.model,
      dimensions: options.dimensions,
      schemaVersion,
      ...(options.scope ? { scope: options.scope } : {}),
    });
    summary.upserts = upserts.indexed;
    summary.upsertsSkipped = upserts.skipped;
    summary.upsertsFailed = upserts.failed;
  }

  summary.pendingUpserts = await countQueue(options.db, "vector_outbox", options.scope);
  summary.pendingDeletes = await countQueue(options.db, "vector_delete_queue", options.scope);

  if (enabled) {
    const syncedAt = now().toISOString();
    await options.db
      .prepare(
        `INSERT INTO index_meta (key, value, updated_at)
         VALUES ('last_sync_at', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .bind(syncedAt, syncedAt)
      .run();
  }
  return summary;
}
