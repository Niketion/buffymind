import { describe, expect, it } from "vitest";
import {
  addObservations,
  createEntities,
  deleteObservations,
  importJsonl,
  readGraph,
} from "../src/db";
import { consumeRebuildSlot, getIndexStatus } from "../src/indexing/reindex";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

const statusConfig = (provider: FakeEmbeddingProvider, enabled = true) => ({
  semanticEnabled: enabled,
  semanticBindingsPresent: true,
  embeddingModel: provider.model,
  embeddingDimensions: provider.dimensions,
  semanticMinScore: 0.35,
});

function deps(db: D1Database, provider: FakeEmbeddingProvider, vector: FakeVectorIndex): SearchDependencies {
  return {
    db,
    semanticEnabled: true,
    embeddingProvider: provider,
    vectorIndex: vector,
    minScore: 0.2,
    vectorizeTimeoutMs: 1000,
    rrfK: 60,
  };
}

describe("P0 regression: late vector mutations after timeout", () => {
  it("does not leave an orphan vector when a timed-out upsert completes after observation deletion", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: ["Il progetto usa PostgreSQL come database relazionale."],
      },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let started!: () => void;
    let release!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    vector.onUpsert = async () => {
      started();
      await gate;
    };
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 60_000,
      leaseMs: 60_000,
      vectorTimeoutMs: 20,
      now: () => new Date("2026-12-18T10:00:00.000Z"),
    };

    // 1-2. Create observation and start the upsert.
    const timedOut = processVectorSync(options);
    await startedPromise;
    // 3. The upsert times out at the Worker boundary (Promise.race).
    const failed = await timedOut;
    expect(failed.upsertsFailed).toBe(1);
    expect(testDb.query("SELECT vector_id FROM vector_tombstones")).toEqual([{ vector_id: "obs-1" }]);

    // 4. Delete the observation; its D1 state and outbox row are removed and
    // the vector deletion is queued.
    await deleteObservations(db, "project", [
      { entityName: "BuffyMind", observations: ["Il progetto usa PostgreSQL come database relazionale."] },
    ]);

    // 5. Process the vector deletion while the original upsert is still running.
    const deleted = await processVectorSync(options);
    expect(deleted.deletes).toBe(1);
    expect(deleted.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(0);

    // 6. The original upsert completes late and recreates the vector.
    release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(vector.countVectors()).toBe(1);

    // 7. Persistent tombstone reconciliation removes the orphan and converges.
    for (let i = 0; i < 8; i++) {
      await processVectorSync(options);
      if (testDb.query("SELECT COUNT(*) AS n FROM vector_tombstones")[0]?.n === 0) break;
    }

    // D1 and Vectorize agree: zero observations and zero orphan vectors.
    expect(testDb.query("SELECT COUNT(*) AS n FROM observations")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_delete_queue")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_tombstones")[0]).toEqual({ n: 0 });
    expect(vector.countVectors()).toBe(0);
    const status = await getIndexStatus(
      db,
      statusConfig(provider),
      undefined,
      new Date("2026-12-18T10:00:00.000Z"),
    );
    expect(status.state).toBe("ready");
    expect(status.pendingTombstones).toBe(0);
    expect(status.pendingUpserts).toBe(0);
    expect(status.pendingDeletes).toBe(0);
    testDb.close();
  });

  it("recovers when Vectorize accepted the upsert but the response never arrived", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: ["Il progetto usa PostgreSQL come database relazionale."],
      },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let calls = 0;
    let releaseLost!: () => void;
    const lostResponse = new Promise<void>((_, reject) => {
      releaseLost = () => reject(new Error("response lost after Vectorize accepted the upsert"));
    });
    const originalUpsert = vector.upsert.bind(vector);
    vector.upsert = async (vectors) => {
      calls++;
      await originalUpsert(vectors);
      if (calls === 1) await lostResponse;
    };
    let current = new Date("2026-12-18T10:00:00.000Z").getTime();
    const now = () => new Date(current);
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      leaseMs: 1000,
      vectorTimeoutMs: 20,
      now,
    };

    const first = await processVectorSync(options);
    expect(first.upsertsFailed).toBe(1);
    // The accepted physical vector is not trusted without D1 state; a durable
    // tombstone remains until the timed-out request settles and state is clean.
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_tombstones")[0]).toEqual({ n: 1 });
    releaseLost();
    await new Promise((resolve) => setTimeout(resolve, 10));

    for (let i = 0; i < 8; i++) {
      current += 1000;
      await processVectorSync(options);
      const state = testDb.query<{ n: number }>("SELECT COUNT(*) AS n FROM observation_vectors")[0];
      const tombstones = testDb.query<{ n: number }>("SELECT COUNT(*) AS n FROM vector_tombstones")[0];
      if (state?.n === 1 && tombstones?.n === 0) break;
    }
    expect(vector.countVectors()).toBe(1);
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 1 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_tombstones")[0]).toEqual({ n: 0 });
    const semantic = await searchMemory(deps(db, provider, vector), {
      query: "PostgreSQL database",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(semantic.results[0]?.content).toContain("PostgreSQL");
    testDb.close();
  });

  it("does not close a tombstone from two confirmations before the Vectorize visibility window", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex(); // Vectorize reports the vector as absent.
    const createdAt = "2026-12-18T10:00:00.000Z";
    testDb.run(
      `INSERT INTO vector_tombstones
         (vector_id, scope, observation_id, content_hash, attempts, confirmations, claim_token, locked_until, last_error, settled_at, verify_after, created_at, updated_at)
       VALUES ('obs-1', 'project', NULL, NULL, 0, 0, NULL, NULL, NULL, NULL, ?, ?, ?)`,
      createdAt,
      createdAt,
      createdAt,
    );
    let current = Date.parse(createdAt);
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      now: () => new Date(current),
    };

    current = Date.parse(createdAt) + 180_000;
    await processVectorSync(options);
    current += 1000;
    await processVectorSync(options);
    const pending = testDb.query<{ confirmations: number; settled_at: string | null }>(
      "SELECT confirmations, settled_at FROM vector_tombstones",
    );
    expect(pending).toHaveLength(1);
    expect(Number(pending[0].confirmations)).toBe(2);
    expect(pending[0].settled_at).toBeNull();

    current = Date.parse(createdAt) + 15 * 60_000 + 1;
    await processVectorSync(options);
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_tombstones")[0]).toEqual({ n: 0 });
    testDb.close();
  });
});

describe("P1 regression: entity type changes reindex observations", () => {
  it("invalidates, enqueues and re-embeds observations only when entity_type changes in merge import", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      now: () => new Date("2026-12-18T10:00:00.000Z"),
    };
    const content = "Il progetto usa PostgreSQL come database relazionale.";
    await createEntities(db, "project", [{ name: "BuffyMind", entityType: "note", observations: [content] }]);
    await processVectorSync(options);
    expect(provider.embedCalls).toBe(1);
    const hashBefore = testDb.query<{ content_hash: string }>("SELECT content_hash FROM observation_vectors")[0]
      .content_hash;

    // Same entity_type: merge import must not enqueue any reindexing work.
    await importJsonl(
      db,
      "project",
      JSON.stringify({ type: "entity", name: "BuffyMind", entityType: "note", observations: [content] }),
      "merge",
    );
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")[0]).toEqual({ n: 0 });
    await processVectorSync(options);
    expect(provider.embedCalls).toBe(1);

    // Changed entity_type: stored vector state is invalidated and the
    // observation is queued; the original observation text is unchanged.
    await importJsonl(
      db,
      "project",
      JSON.stringify({ type: "entity", name: "BuffyMind", entityType: "technology", observations: [content] }),
      "merge",
    );
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT observation_id, attempts, exhausted_at FROM vector_outbox")).toEqual([
      { observation_id: 1, attempts: 0, exhausted_at: null },
    ]);
    expect((await readGraph(db, "project")).entities[0]).toMatchObject({
      name: "BuffyMind",
      entityType: "technology",
      observations: [content],
    });

    // Old vector is rejected while state is invalidated.
    const before = await searchMemory(deps(db, provider, vector), {
      query: "PostgreSQL database relazionale",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(before.results).toEqual([]);

    await processVectorSync(options);
    expect(provider.embedCalls).toBe(2);
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 1 });
    const hashAfter = testDb.query<{ content_hash: string }>("SELECT content_hash FROM observation_vectors")[0]
      .content_hash;
    expect(hashAfter).not.toBe(hashBefore);
    const after = await searchMemory(deps(db, provider, vector), {
      query: "PostgreSQL database relazionale",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(after.results[0]).toMatchObject({ content, entityType: "technology", scope: "project" });
    testDb.close();
  });
});

describe("P1 regression: retry exhaustion resets on new modifications", () => {
  it("resets attempts, exhausted_at, last_error, claim_token and locked_until when an observation changes", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    provider.failEmbed = true;
    const vector = new FakeVectorIndex();
    await createEntities(db, "project", [
      { name: "BuffyMind", entityType: "project", observations: ["Il progetto usa PostgreSQL."] },
    ]);
    let current = new Date("2026-12-18T10:00:00.000Z").getTime();
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      leaseMs: 1000,
      maxAttempts: 1,
      now: () => new Date(current),
    };
    await processVectorSync(options);
    const exhausted = testDb.query<{ exhausted_at: string | null; attempts: number }>(
      "SELECT exhausted_at, attempts FROM vector_outbox WHERE observation_id = 1",
    )[0];
    expect(exhausted.exhausted_at).not.toBeNull();
    expect(exhausted.attempts).toBe(1);
    // An exhausted row is not automatically retried without a new modification.
    provider.failEmbed = false;
    current += 60_000;
    expect((await processVectorSync(options)).upserts).toBe(0);
    expect(testDb.query("SELECT exhausted_at FROM vector_outbox WHERE observation_id = 1")[0].exhausted_at).not.toBeNull();

    testDb.run(
      "UPDATE observations SET content = ? WHERE id = 1",
      "Il progetto usa PostgreSQL e Redis.",
    );
    const reset = testDb.query<{
      attempts: number;
      exhausted_at: string | null;
      last_error: string | null;
      claim_token: string | null;
      locked_until: string | null;
    }>("SELECT attempts, exhausted_at, last_error, claim_token, locked_until FROM vector_outbox WHERE observation_id = 1")[0];
    expect(reset).toEqual({
      attempts: 0,
      exhausted_at: null,
      last_error: null,
      claim_token: null,
      locked_until: null,
    });
    const recovered = await processVectorSync(options);
    expect(recovered.upserts).toBe(1);
    expect(recovered.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(1);
    testDb.close();
  });

  it("does not reset an exhausted job on a no-op observation update", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    provider.failEmbed = true;
    const vector = new FakeVectorIndex();
    await createEntities(db, "project", [
      { name: "BuffyMind", entityType: "project", observations: ["Il progetto usa PostgreSQL."] },
    ]);
    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      maxAttempts: 1,
      now: () => new Date("2026-12-18T10:00:00.000Z"),
    });
    const before = testDb.query<{ attempts: number; exhausted_at: string | null; last_error: string | null }>(
      "SELECT attempts, exhausted_at, last_error FROM vector_outbox WHERE observation_id = 1",
    )[0];
    expect(before.attempts).toBe(1);
    expect(before.exhausted_at).not.toBeNull();

    testDb.run("UPDATE observations SET content = content WHERE id = 1");

    const after = testDb.query<{ attempts: number; exhausted_at: string | null; last_error: string | null }>(
      "SELECT attempts, exhausted_at, last_error FROM vector_outbox WHERE observation_id = 1",
    )[0];
    expect(after).toEqual(before);
    testDb.close();
  });

  it("applies the additive migrations over a database migrated only through 0003", () => {
    const testDb = new TestD1({
      migrations: ["0001_init.sql", "0002_hybrid_search.sql", "0003_hardening.sql"],
    });
    testDb.run(
      "INSERT INTO entities (scope, name, entity_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      "project",
      "BuffyMind",
      "project",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    testDb.run(
      "INSERT INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)",
      "project",
      "BuffyMind",
      "Old observation",
      "2026-01-01T00:00:00.000Z",
    );
    testDb.run(
      "UPDATE vector_outbox SET attempts = 8, last_error = 'previous', exhausted_at = ?, claim_token = 't', locked_until = ? WHERE observation_id = 1",
      "2026-01-02T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    );
    for (const migration of ["0004_vector_tombstones.sql", "0005_retry_reset_trigger.sql", "0006_entity_type_reindex.sql"]) {
      testDb.applyMigration(migration);
    }
    testDb.run("UPDATE observations SET content = ? WHERE id = 1", "Modified observation");
    const row = testDb.query<{ attempts: number; exhausted_at: string | null; last_error: string | null; claim_token: string | null; locked_until: string | null }>(
      "SELECT attempts, exhausted_at, last_error, claim_token, locked_until FROM vector_outbox WHERE observation_id = 1",
    )[0];
    expect(row).toEqual({
      attempts: 0,
      exhausted_at: null,
      last_error: null,
      claim_token: null,
      locked_until: null,
    });
    testDb.close();
  });
});

describe("P2 regression: atomic rebuild cooldown", () => {
  it("grants the cooldown slot to only one concurrent request", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const now = new Date("2026-12-18T10:00:00.000Z");
    const results = await Promise.all(
      Array.from({ length: 5 }, () => consumeRebuildSlot(db, "project", 600_000, now)),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(1);
    expect(results.filter((result) => !result.allowed).every((result) => result.retryAfterSeconds === 600)).toBe(true);
    testDb.close();
  });

  it("keeps global and scoped rebuild cooldowns coherent", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const t0 = new Date("2026-12-18T10:00:00.000Z");
    expect((await consumeRebuildSlot(db, "project", 600_000, t0)).allowed).toBe(true);
    const globalBlocked = await consumeRebuildSlot(db, undefined, 600_000, new Date(t0.getTime() + 1000));
    expect(globalBlocked.allowed).toBe(false);
    expect(globalBlocked.retryAfterSeconds).toBe(599);
    // Other scopes are not blocked by a single scope slot.
    expect((await consumeRebuildSlot(db, "personal", 600_000, new Date(t0.getTime() + 1000))).allowed).toBe(true);

    const t1 = new Date("2026-12-18T12:00:00.000Z");
    expect((await consumeRebuildSlot(db, undefined, 600_000, t1)).allowed).toBe(true);
    for (const scope of ["personal", "professional", "project"] as const) {
      const blocked = await consumeRebuildSlot(db, scope, 600_000, new Date(t1.getTime() + 30_000));
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBe(570);
    }
    testDb.close();
  });
});
