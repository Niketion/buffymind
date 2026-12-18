import { describe, expect, it } from "vitest";
import {
  addObservations,
  createEntities,
  deleteEntities,
  deleteObservations,
} from "../src/db";
import { enqueueRebuildVectors, getIndexStatus } from "../src/indexing/reindex";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

async function seed(testDb: TestD1): Promise<D1Database> {
  const db = testDb.asD1();
  await createEntities(db, "project", [
    {
      name: "BuffyMind",
      entityType: "project",
      observations: [
        "Il progetto usa PostgreSQL come database relazionale.",
        "Il deploy avviene su Cloudflare Workers con D1.",
      ],
    },
  ]);
  return db;
}

describe("persistent vector sync", () => {
  it("indexes observations after D1 writes with no text in vector metadata", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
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
    expect(summary.enabled).toBe(true);
    expect(summary.upserts).toBe(2);
    expect(summary.upsertsFailed).toBe(0);
    expect(summary.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(2);
    expect(vector.idsInNamespace("project")).toHaveLength(2);

    const states = testDb.query<{ model: string; scope: string }>(
      "SELECT model, scope FROM observation_vectors ORDER BY observation_id",
    );
    expect(states).toEqual([
      { model: provider.model, scope: "project" },
      { model: provider.model, scope: "project" },
    ]);
    const status = await getIndexStatus(
      db,
      {
        semanticEnabled: true,
        semanticBindingsPresent: true,
        embeddingModel: provider.model,
        embeddingDimensions: provider.dimensions,
        semanticMinScore: 0.35,
      },
      "project",
    );
    expect(status.observations).toBe(2);
    expect(status.indexed).toBe(2);
    expect(status.pendingUpserts).toBe(0);
    expect(status.pendingDeletes).toBe(0);
    testDb.close();
  });

  it("does not re-embed duplicates or already up-to-date observations", async () => {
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
    };

    await createEntities(db, "project", [
      { name: "Shared", entityType: "technology", observations: ["Redis cache for frequent queries."] },
    ]);
    await createEntities(db, "personal", [
      { name: "Shared", entityType: "technology", observations: ["Redis cache for frequent queries."] },
    ]);

    // Same embedding text in two scopes: one embedding call, two vectors.
    const summary = await processVectorSync({ ...options, upsertLimit: 10 });
    expect(summary.upserts).toBe(2);
    expect(provider.embedCalls).toBe(1);
    expect(provider.textsEmbedded).toBe(1);
    expect(vector.countVectors()).toBe(2);

    // Duplicate observation write is ignored by D1 and creates no outbox work.
    await addObservations(db, "project", [
      { entityName: "Shared", contents: ["Redis cache for frequent queries."] },
    ]);
    expect(testDb.query("SELECT * FROM vector_outbox")).toHaveLength(0);
    await processVectorSync({ ...options, upsertLimit: 10 });
    expect(provider.embedCalls).toBe(1);
    expect(vector.upsertCalls).toBe(1);

    // A repeated queue entry for an already indexed observation is skipped.
    testDb.run(
      "INSERT INTO vector_outbox (observation_id, scope, created_at, updated_at) VALUES (1, 'project', ?, ?)",
      "2026-12-18T00:00:00.000Z",
      "2026-12-18T00:00:00.000Z",
    );
    const skipped = await processVectorSync({ ...options, upsertLimit: 10 });
    expect(skipped.upserts).toBe(0);
    expect(skipped.upsertsSkipped).toBe(1);
    expect(provider.embedCalls).toBe(1);
    expect(skipped.pendingUpserts).toBe(0);
    testDb.close();
  });

  it("keeps memory writes working when embeddings fail and retries with backoff", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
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
      retryBaseMs: 60_000,
      leaseMs: 60_000,
      now,
    };

    const first = await processVectorSync(options);
    expect(first.upserts).toBe(0);
    expect(first.upsertsFailed).toBe(2);
    expect(first.pendingUpserts).toBe(2);
    expect(testDb.query<{ content: string }>("SELECT content FROM observations")).toHaveLength(2);

    const rows = testDb.query<{ attempts: number; last_error: string; locked_until: string }>(
      "SELECT attempts, last_error, locked_until FROM vector_outbox",
    );
    expect(rows[0].attempts).toBe(1);
    expect(rows[0].last_error.length).toBeGreaterThan(0);
    expect(rows[0].last_error).not.toContain("PostgreSQL");
    expect(rows[0].last_error).not.toContain("Cloudflare");
    expect(new Date(rows[0].locked_until).getTime()).toBeGreaterThan(current);

    // Before the backoff expires, nothing is retried.
    const tooEarly = await processVectorSync(options);
    expect(tooEarly.upserts).toBe(0);
    expect(tooEarly.upsertsFailed).toBe(0);
    expect(tooEarly.pendingUpserts).toBe(2);
    expect(provider.embedCalls).toBe(1);

    current += 61_000;
    provider.failEmbed = false;
    const retry = await processVectorSync(options);
    expect(retry.upserts).toBe(2);
    expect(retry.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(2);
    testDb.close();
  });

  it("retries failed vector deletes without ever returning deleted memories", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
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
    expect(vector.countVectors()).toBe(2);

    await deleteObservations(db, "project", [
      { entityName: "BuffyMind", observations: ["Il progetto usa PostgreSQL come database relazionale."] },
    ]);
    // Deleted from D1 immediately; vector deletion fails once.
    vector.failDelete = true;
    const failed = await processVectorSync(options);
    expect(failed.deletes).toBe(0);
    expect(failed.deletesFailed).toBe(1);
    expect(failed.pendingDeletes).toBe(1);
    expect(vector.countVectors()).toBe(2);

    const searchDeps: SearchDependencies = {
      db,
      semanticEnabled: true,
      embeddingProvider: provider,
      vectorIndex: vector,
      minScore: 0.2,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };
    const whilePending = await searchMemory(searchDeps, {
      query: "PostgreSQL database relazionale",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(whilePending.results.some((item) => item.content.includes("PostgreSQL"))).toBe(false);

    vector.failDelete = false;
    const recovered = await processVectorSync(options);
    expect(recovered.deletes).toBe(1);
    expect(recovered.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(1);
    const deletes = testDb.query<{ attempts: number; last_error: string | null }>(
      "SELECT attempts, last_error FROM vector_delete_queue",
    );
    expect(deletes).toEqual([]);
    testDb.close();
  });

  it("retries failed vector upserts and keeps queued work", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    vector.failUpsert = true;
    const options = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    };
    const failed = await processVectorSync(options);
    expect(failed.upsertsFailed).toBe(2);
    expect(failed.pendingUpserts).toBe(2);
    expect(vector.countVectors()).toBe(0);

    vector.failUpsert = false;
    const recovered = await processVectorSync(options);
    expect(recovered.upserts).toBe(2);
    expect(recovered.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(2);
    testDb.close();
  });

  it("handles deletes of entities and replaces stale observations", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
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
    await deleteEntities(db, "project", ["BuffyMind"]);
    expect(vector.countVectors()).toBe(2); // deletion is queued, not yet processed
    const summary = await processVectorSync(options);
    expect(summary.deletes).toBe(2);
    expect(vector.countVectors()).toBe(0);
    expect(testDb.query("SELECT * FROM observation_vectors")).toHaveLength(0);
    expect(testDb.query("SELECT * FROM vector_outbox")).toHaveLength(0);
    testDb.close();
  });

  it("respects batch limits, resumes backfill and filters by scope", async () => {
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
    };
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: [`Obs ${"PostgreSQL"} one`, `Obs Redis two`, `Obs Vectorize three`, `Obs Vitest four`, `Obs Workers five`],
      },
    ]);
    await createEntities(db, "personal", [
      { name: "Profilo", entityType: "person", observations: ["Vive a Milano."] },
    ]);

    const personalOnly = await processVectorSync({ ...options, scope: "personal", upsertLimit: 10 });
    expect(personalOnly.upserts).toBe(1);
    expect(personalOnly.pendingUpserts).toBe(0);
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")[0]).toEqual({ n: 5 });
    expect(vector.idsInNamespace("personal")).toHaveLength(1);
    expect(vector.idsInNamespace("project")).toHaveLength(0);

    const first = await processVectorSync({ ...options, upsertLimit: 2 });
    expect(first.upserts).toBe(2);
    expect(first.pendingUpserts).toBe(3);
    const second = await processVectorSync({ ...options, upsertLimit: 2 });
    expect(second.upserts).toBe(2);
    expect(second.pendingUpserts).toBe(1);
    const third = await processVectorSync({ ...options, upsertLimit: 2 });
    expect(third.upserts).toBe(1);
    expect(third.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(6);
    testDb.close();
  });

  it("supports rebuild and embedding model changes without duplicating vectors", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
    const providerV1 = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: providerV1,
      model: providerV1.model,
      dimensions: providerV1.dimensions,
      retryBaseMs: 0,
    });
    const idsBefore = vector.idsInNamespace("project").sort();
    expect(idsBefore).toHaveLength(2);

    const providerV2 = new FakeEmbeddingProvider({ model: "fake-concepts-v2" });
    await enqueueRebuildVectors(db, { scope: "project" });
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")[0]).toEqual({ n: 2 });

    // Old vectors have the old model metadata and are ignored before reindexing.
    const depsV2: SearchDependencies = {
      db,
      semanticEnabled: true,
      embeddingProvider: providerV2,
      vectorIndex: vector,
      minScore: 0,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };
    const beforeReindex = await searchMemory(depsV2, {
      query: "PostgreSQL database",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(beforeReindex.results).toEqual([]);

    const rebuilt = await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: providerV2,
      model: providerV2.model,
      dimensions: providerV2.dimensions,
      retryBaseMs: 0,
    });
    expect(rebuilt.upserts).toBe(2);
    expect(rebuilt.pendingUpserts).toBe(0);
    expect(vector.idsInNamespace("project").sort()).toEqual(idsBefore);
    expect(vector.countVectors()).toBe(2);

    const afterReindex = await searchMemory(depsV2, {
      query: "PostgreSQL database",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(afterReindex.results[0]?.content).toContain("PostgreSQL");
    testDb.close();
  });

  it("prevents concurrent workers from processing the same queued rows", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    let release!: () => void;
    let started!: () => void;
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
      upsertLimit: 5,
      now: () => new Date("2026-12-18T10:00:00.000Z"),
    };
    const firstPromise = processVectorSync(options);
    await startedPromise;
    const second = await processVectorSync(options);
    expect(second.upserts).toBe(0);
    expect(second.upsertsFailed).toBe(0);
    expect(second.pendingUpserts).toBe(2);
    release();
    const first = await firstPromise;
    expect(first.upserts).toBe(2);
    expect(first.pendingUpserts).toBe(0);
    expect(provider.embedCalls).toBe(1);
    testDb.close();
  });

  it("recovers rows left claimed by a crashed worker after lease expiry", async () => {
    const testDb = new TestD1();
    const db = await seed(testDb);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    testDb.run(
      "UPDATE vector_outbox SET claim_token = 'dead-worker', locked_until = ?",
      "2026-12-18T09:00:00.000Z",
    );
    const summary = await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      now: () => new Date("2026-12-18T10:00:00.000Z"),
    });
    expect(summary.upserts).toBe(2);
    expect(summary.pendingUpserts).toBe(0);
    testDb.close();
  });

  it("cleans up outbox rows whose observation no longer exists", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    testDb.run(
      "INSERT INTO vector_outbox (observation_id, scope, created_at, updated_at) VALUES (999, 'project', ?, ?)",
      "2026-12-18T00:00:00.000Z",
      "2026-12-18T00:00:00.000Z",
    );
    const summary = await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    });
    expect(summary.upserts).toBe(0);
    expect(summary.pendingUpserts).toBe(0);
    expect(provider.embedCalls).toBe(0);
    testDb.close();
  });
});
