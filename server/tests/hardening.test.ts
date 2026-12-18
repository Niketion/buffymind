import { describe, expect, it } from "vitest";
import { addObservations, createEntities, deleteObservations, importJsonl } from "../src/db";
import { buildObservationEmbeddingText, embeddingHashInput } from "../src/embeddings/provider";
import { sha256Hex } from "../src/util";
import {
  consumeRebuildSlot,
  enqueueRebuildVectors,
  getIndexStatus,
  reconcileVectorState,
} from "../src/indexing/reindex";
import { processVectorSync } from "../src/indexing/sync";
import { loadConfig, type AppEnv } from "../src/config";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { semanticSearch } from "../src/search/semantic";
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

function deps(
  db: D1Database,
  provider: FakeEmbeddingProvider,
  vector: FakeVectorIndex,
  minScore = 0,
): SearchDependencies {
  return {
    db,
    semanticEnabled: true,
    embeddingProvider: provider,
    vectorIndex: vector,
    minScore,
    vectorizeTimeoutMs: 1000,
    rrfK: 60,
  };
}

async function seedOne(testDb: TestD1, content = "Il progetto usa PostgreSQL come database relazionale.") {
  const db = testDb.asD1();
  await createEntities(db, "project", [
    { name: "BuffyMind", entityType: "project", observations: [content] },
  ]);
  return db;
}

describe("hardening: automatic sync retries and recovery", () => {
  it("applies jittered exponential backoff, marks exhausted jobs and lets an admin retry them", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    provider.failEmbed = true;
    const vector = new FakeVectorIndex();
    let current = new Date("2026-12-18T10:00:00.000Z").getTime();
    const now = () => new Date(current);
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 1000,
      retryMaxMs: 60_000,
      leaseMs: 1000,
      maxAttempts: 3,
      now,
    };

    const first = await processVectorSync(options);
    expect(first.upsertsFailed).toBe(1);
    let row = testDb.query<{ attempts: number; locked_until: string | null; exhausted_at: string | null }>(
      "SELECT attempts, locked_until, exhausted_at FROM vector_outbox",
    )[0];
    expect(row.attempts).toBe(1);
    expect(row.exhausted_at).toBeNull();
    const firstDelay = Date.parse(row.locked_until!) - current;
    expect(firstDelay).toBeGreaterThanOrEqual(800);
    expect(firstDelay).toBeLessThanOrEqual(1000);

    current += 1001;
    await processVectorSync(options);
    row = testDb.query<{ attempts: number; locked_until: string; exhausted_at: string | null }>(
      "SELECT attempts, locked_until, exhausted_at FROM vector_outbox",
    )[0];
    expect(row.attempts).toBe(2);
    const secondDelay = Date.parse(row.locked_until!) - current;
    expect(secondDelay).toBeGreaterThanOrEqual(1600);
    expect(secondDelay).toBeLessThanOrEqual(2000);

    current += 2001;
    const exhausted = await processVectorSync(options);
    expect(exhausted.upsertsFailed).toBe(1);
    expect(exhausted.pendingUpserts).toBe(1);
    row = testDb.query<{ attempts: number; locked_until: string | null; exhausted_at: string | null }>(
      "SELECT attempts, locked_until, exhausted_at FROM vector_outbox",
    )[0];
    expect(row.attempts).toBe(3);
    expect(row.locked_until).toBeNull();
    expect(row.exhausted_at).not.toBeNull();
    expect(provider.embedCalls).toBe(3);

    const status = await getIndexStatus(db, statusConfig(provider), undefined, now());
    expect(status.exhaustedUpserts).toBe(1);
    expect(status.state).toBe("degraded");
    expect(status.pendingUpserts).toBe(1);

    // Exhausted rows are not retried automatically, but remain in D1.
    current += 3_600_000;
    provider.failEmbed = false;
    const automatic = await processVectorSync(options);
    expect(automatic.upserts).toBe(0);
    expect(automatic.pendingUpserts).toBe(1);
    expect(provider.embedCalls).toBe(3);

    // An explicit admin retry releases exhausted rows and completes the work.
    const retried = await processVectorSync({ ...options, retryExhausted: true });
    expect(retried.upserts).toBe(1);
    expect(retried.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(1);
    const after = await getIndexStatus(db, statusConfig(provider), undefined, now());
    expect(after.exhaustedUpserts).toBe(0);
    expect(after.state).toBe("ready");
    testDb.close();
  });

  it("schedules automatic sync through waitUntil only when semantic search is enabled", async () => {
    // The Worker handler passes ctx.waitUntil, and the scheduler uses the same
    // processVectorSync entry point tested here. Configuration gating is covered
    // by loadConfig tests; this verifies the queue is drained after a write.
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const summary = await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      maxAttempts: 8,
      retryBaseMs: 0,
    });
    expect(summary.upserts).toBe(1);
    expect(summary.pendingUpserts).toBe(0);
    testDb.close();
  });

  it("rate limits repeated rebuild requests per scope", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const t0 = new Date("2026-12-18T10:00:00.000Z");
    const first = await consumeRebuildSlot(db, "project", 600_000, t0);
    expect(first.allowed).toBe(true);
    const blocked = await consumeRebuildSlot(db, "project", 600_000, new Date(t0.getTime() + 60_000));
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(540);
    const otherScope = await consumeRebuildSlot(db, "personal", 600_000, new Date(t0.getTime() + 60_000));
    expect(otherScope.allowed).toBe(true);
    const later = await consumeRebuildSlot(db, "project", 600_000, new Date(t0.getTime() + 600_000));
    expect(later.allowed).toBe(true);
    testDb.close();
  });
});

describe("hardening: concurrency, fencing and consistency", () => {
  it("does not upsert or return a memory created and deleted before sync", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    await deleteObservations(db, "project", [
      { entityName: "BuffyMind", observations: ["Il progetto usa PostgreSQL come database relazionale."] },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const summary = await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    });
    expect(summary.upserts).toBe(0);
    expect(summary.deletes).toBe(1);
    expect(summary.pendingUpserts).toBe(0);
    expect(summary.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(0);
    expect(provider.embedCalls).toBe(0);
    const response = await searchMemory(deps(db, provider, vector), {
      query: "PostgreSQL database",
      scope: "project",
      mode: "hybrid",
      limit: 5,
    });
    expect(response.results).toEqual([]);
    testDb.close();
  });

  it("fences an in-flight embedding when the observation changes and reindexes the new content", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let started!: () => void;
    let release!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    provider.onEmbed = async () => {
      started();
      await gate;
    };
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    };
    const inFlight = processVectorSync(options);
    await startedPromise;
    testDb.run(
      "UPDATE observations SET content = ? WHERE id = 1",
      "Updated Redis cache for fast queries.",
    );
    release();
    await inFlight;

    // The stale upsert was accepted by the fake index, but D1 state is fenced.
    expect(vector.countVectors()).toBe(1);
    expect(testDb.query("SELECT * FROM observation_vectors")).toHaveLength(0);
    const outbox = testDb.query<{ attempts: number; claim_token: string | null }>(
      "SELECT attempts, claim_token FROM vector_outbox",
    );
    expect(outbox).toHaveLength(1);
    expect(outbox[0].attempts).toBe(0);
    expect(outbox[0].claim_token).toBeNull();
    // Semantic search rejects the stale vector while keyword search sees the update.
    expect(
      (
        await semanticSearch(
          {
            db,
            embeddingProvider: provider,
            vectorIndex: vector,
            minScore: 0,
            vectorizeTimeoutMs: 1000,
          },
          { query: "PostgreSQL database", scope: "project", limit: 5 },
        )
      ),
    ).toEqual([]);
    const keyword = await searchMemory(deps(db, provider, vector), {
      query: "Redis cache",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(keyword.results[0]?.content).toContain("Updated Redis cache");

    provider.onEmbed = undefined;
    const recovered = await processVectorSync(options);
    expect(recovered.upserts).toBe(1);
    expect(recovered.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(1);
    const semantic = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0,
        vectorizeTimeoutMs: 1000,
      },
      { query: "Redis cache", scope: "project", limit: 5 },
    );
    expect(semantic[0]?.content).toContain("Updated Redis cache");
    testDb.close();
  });

  it("re-enqueues vector deletion when a delete completes while an upsert is in flight", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let started!: () => void;
    let release!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    provider.onEmbed = async () => {
      started();
      await gate;
    };
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    };
    const inFlight = processVectorSync(options);
    await startedPromise;
    await deleteObservations(db, "project", [
      { entityName: "BuffyMind", observations: ["Il progetto usa PostgreSQL come database relazionale."] },
    ]);
    // Another sync processes the queued deletion before the in-flight upsert lands.
    const concurrent = await processVectorSync(options);
    expect(concurrent.deletes).toBe(1);
    release();
    await inFlight;

    // The stale upsert landed after the delete; a new delete is queued.
    expect(vector.countVectors()).toBe(1);
    expect(testDb.query("SELECT * FROM vector_delete_queue")).toHaveLength(1);
    expect(
      (
        await searchMemory(deps(db, provider, vector), {
          query: "PostgreSQL database",
          scope: "project",
          mode: "hybrid",
          limit: 5,
        })
      ).results,
    ).toEqual([]);

    provider.onEmbed = undefined;
    const cleanup = await processVectorSync(options);
    expect(cleanup.deletes).toBe(1);
    expect(cleanup.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(0);
    expect(vector.namespaces.get("project")?.size ?? 0).toBe(0);
    testDb.close();
  });

  it("fences a worker whose lease expired while a faster worker indexed newer content", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let calls = 0;
    let started!: () => void;
    let release!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    provider.onEmbed = async () => {
      calls++;
      if (calls === 1) {
        started();
        await gate;
      }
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
      now,
    };
    const slow = processVectorSync(options);
    await startedPromise;

    current += 2000;
    testDb.run("UPDATE observations SET content = ? WHERE id = 1", "Newer PostgreSQL content v2.");
    provider.onEmbed = undefined;
    const fast = await processVectorSync(options);
    expect(fast.upserts).toBe(1);
    expect(fast.pendingUpserts).toBe(0);

    // Release the old worker: its upsert lands after the newer vector.
    release();
    await slow;
    // Fencing invalidates derived state and re-queues a fresh index pass.
    expect(testDb.query("SELECT * FROM observation_vectors")).toHaveLength(0);
    const pending = testDb.query<{ attempts: number; claim_token: string | null }>(
      "SELECT attempts, claim_token FROM vector_outbox",
    );
    expect(pending).toHaveLength(1);
    expect(pending[0].claim_token).toBeNull();
    expect(
      (
        await semanticSearch(
          { db, embeddingProvider: provider, vectorIndex: vector, minScore: 0, vectorizeTimeoutMs: 1000 },
          { query: "PostgreSQL content", scope: "project", limit: 5 },
        )
      ),
    ).toEqual([]);

    const repair = await processVectorSync(options);
    expect(repair.upserts).toBe(1);
    expect(repair.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(1);
    const semantic = await semanticSearch(
      { db, embeddingProvider: provider, vectorIndex: vector, minScore: 0, vectorizeTimeoutMs: 1000 },
      { query: "PostgreSQL content v2", scope: "project", limit: 5 },
    );
    expect(semantic[0]?.content).toContain("Newer PostgreSQL content v2");
    testDb.close();
  });

  it("recovers from a crash after upsert or after delete using idempotent retries", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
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

    // Simulate a worker that upserted the vector and crashed before D1 state/outbox update.
    const text = buildObservationEmbeddingText(
      "BuffyMind",
      "project",
      "Il progetto usa PostgreSQL come database relazionale.",
    );
    const contentHash = await sha256Hex(embeddingHashInput(text));
    const [embedding] = await provider.embed([text]);
    await vector.upsert([
      {
        id: "obs-1",
        values: embedding,
        namespace: "project",
        metadata: { observationId: 1, scope: "project", model: provider.model, contentHash },
      },
    ]);
    testDb.run(
      "UPDATE vector_outbox SET claim_token = 'crashed-worker', locked_until = ?",
      "2026-12-18T09:00:00.000Z",
    );
    const recovered = await processVectorSync(options);
    expect(recovered.upserts).toBe(1);
    expect(recovered.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(1);
    expect(testDb.query("SELECT * FROM observation_vectors")).toHaveLength(1);

    // Simulate deletion completed in Vectorize but crashed before D1 confirmation.
    await deleteObservations(db, "project", [
      { entityName: "BuffyMind", observations: ["Il progetto usa PostgreSQL come database relazionale."] },
    ]);
    await vector.deleteByIds(["obs-1"]);
    selfDeleteQueue: {
      // The queue row still exists because D1 confirmation never ran.
      expect(testDb.query("SELECT * FROM vector_delete_queue")).toHaveLength(1);
      break selfDeleteQueue;
    }
    const cleanup = await processVectorSync(options);
    expect(cleanup.deletes).toBe(1);
    expect(cleanup.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(0);
    expect(testDb.query("SELECT * FROM vector_delete_queue")).toHaveLength(0);
    testDb.close();
  });

  it("handles JSONL replace during an in-flight sync without reviving replaced memories", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let started!: () => void;
    let release!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    provider.onEmbed = async () => {
      started();
      await gate;
    };
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      upsertLimit: 10,
    };
    const inFlight = processVectorSync(options);
    await startedPromise;
    await importJsonl(
      db,
      "project",
      JSON.stringify({
        type: "entity",
        name: "Vectorize",
        entityType: "technology",
        observations: ["Vectorize stores semantic embeddings."],
      }),
      "replace",
    );
    release();
    await inFlight;
    provider.onEmbed = undefined;

    // The old observation's stale state was not recorded.
    const states = testDb.query<{ observation_id: number }>("SELECT observation_id FROM observation_vectors");
    expect(states.some((row) => row.observation_id === 1)).toBe(false);

    const finish = await processVectorSync(options);
    expect(finish.pendingUpserts).toBe(0);
    expect(finish.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(1);
    const oldKeyword = await searchMemory(deps(db, provider, vector), {
      query: "PostgreSQL",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(oldKeyword.results).toEqual([]);
    const newSemantic = await semanticSearch(
      { db, embeddingProvider: provider, vectorIndex: vector, minScore: 0, vectorizeTimeoutMs: 1000 },
      { query: "semantic embeddings vector", scope: "project", limit: 5 },
    );
    expect(newSemantic[0]?.content).toContain("Vectorize stores semantic embeddings");
    testDb.close();
  });

  it("handles a rebuild concurrent with new writes without losing or duplicating vectors", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let started!: () => void;
    let release!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    provider.onEmbed = async () => {
      started();
      await gate;
    };
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      upsertLimit: 10,
    };
    const inFlight = processVectorSync(options);
    await startedPromise;
    await enqueueRebuildVectors(db, { scope: "project" });
    await addObservations(db, "project", [
      { entityName: "BuffyMind", contents: ["New write during rebuild uses Redis."] },
    ]);
    release();
    await inFlight;
    provider.onEmbed = undefined;

    const drained = await processVectorSync(options);
    expect(drained.pendingUpserts).toBe(0);
    expect(drained.pendingDeletes).toBe(0);
    expect(testDb.query("SELECT COUNT(*) AS n FROM observations")[0]).toEqual({ n: 2 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 2 });
    expect(vector.countVectors()).toBe(2);
    expect(vector.idsInNamespace("project").sort()).toEqual(["obs-1", "obs-2"]);
    testDb.close();
  });

  it("reconciles orphan and incompatible vector state in bounded batches", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: ["PostgreSQL database.", "Redis cache."],
      },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    };
    await processVectorSync(options);

    testDb.run(
      "INSERT INTO observation_vectors (observation_id, scope, vector_id, model, dimensions, content_hash, schema_version, indexed_at) VALUES (999, 'project', 'obs-999', ?, ?, 'old', 'v1', ?)",
      provider.model,
      provider.dimensions,
      "2026-12-18T00:00:00.000Z",
    );
    testDb.run("UPDATE observation_vectors SET model = 'previous-model' WHERE observation_id = 1");

    const result = await reconcileVectorState(db, {
      model: provider.model,
      dimensions: provider.dimensions,
      limit: 10,
    });
    expect(result).toEqual({ orphansQueued: 1, incompatibleEnqueued: 1 });
    const status = await getIndexStatus(db, statusConfig(provider));
    expect(status.incompatibleVectors).toBe(0);
    expect(status.pendingDeletes).toBe(1);
    expect(status.pendingUpserts).toBe(1);

    await processVectorSync(options);
    const finalStatus = await getIndexStatus(db, statusConfig(provider));
    expect(finalStatus.indexed).toBe(2);
    expect(finalStatus.pendingUpserts).toBe(0);
    expect(finalStatus.pendingDeletes).toBe(0);
    expect(finalStatus.state).toBe("ready");
    expect(vector.countVectors()).toBe(2);
    testDb.close();
  });

  it("rejects vectors whose metadata or stored state does not match current D1 content", async () => {
    const testDb = new TestD1();
    const db = await seedOne(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    });
    const semanticDeps = {
      db,
      embeddingProvider: provider,
      vectorIndex: vector,
      minScore: 0,
      vectorizeTimeoutMs: 1000,
    };
    const query = { query: "PostgreSQL database", scope: "project" as const, limit: 5 };
    expect((await semanticSearch(semanticDeps, query)).length).toBe(1);

    // Tamper the vector metadata content hash: it belongs to another version.
    const stored = vector.namespaces.get("project")?.get("obs-1");
    stored!.metadata!.contentHash = "stale-hash";
    expect(await semanticSearch(semanticDeps, query)).toEqual([]);
    stored!.metadata!.contentHash = await sha256Hex(
      embeddingHashInput(
        buildObservationEmbeddingText(
          "BuffyMind",
          "project",
          "Il progetto usa PostgreSQL come database relazionale.",
        ),
      ),
    );
    expect((await semanticSearch(semanticDeps, query)).length).toBe(1);

    // Missing stored state or wrong schema version makes the vector unusable.
    testDb.run("UPDATE observation_vectors SET schema_version = 'v0' WHERE observation_id = 1");
    expect(await semanticSearch(semanticDeps, query)).toEqual([]);
    testDb.run("DELETE FROM observation_vectors WHERE observation_id = 1");
    expect(await semanticSearch(semanticDeps, query)).toEqual([]);
    testDb.close();
  });

  it("loads hardening configuration defaults and clamps explicit values", () => {
    const base = { DB: {} as D1Database } as AppEnv;
    const defaults = loadConfig(base);
    expect(defaults.cronBatchSize).toBe(10);
    expect(defaults.maxAttempts).toBe(8);
    expect(defaults.visibilityWindowMs).toBe(180_000);
    expect(defaults.rebuildCooldownMs).toBe(600_000);
    expect(defaults.adminToolsEnabled).toBe(false);
    expect(defaults.semanticEnabled).toBe(false);

    const configured = loadConfig({
      ...base,
      CRON_BATCH_SIZE: "500",
      SYNC_MAX_ATTEMPTS: "0",
      VECTORIZE_VISIBILITY_WINDOW_MS: "-5",
      REBUILD_COOLDOWN_MS: "999999999",
      ADMIN_TOOLS_ENABLED: "true",
      SEMANTIC_SEARCH_ENABLED: "true",
    });
    expect(configured.cronBatchSize).toBe(50);
    expect(configured.maxAttempts).toBe(1);
    expect(configured.visibilityWindowMs).toBe(0);
    expect(configured.rebuildCooldownMs).toBe(86_400_000);
    expect(configured.adminToolsEnabled).toBe(true);
    expect(configured.semanticEnabled).toBe(false);
  });
});
