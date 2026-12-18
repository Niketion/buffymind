import { describe, expect, it } from "vitest";
import { createEntities, deleteObservations } from "../src/db";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { semanticSearch, SemanticSearchUnavailableError } from "../src/search/semantic";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

async function setup(): Promise<{
  testDb: TestD1;
  db: D1Database;
  provider: FakeEmbeddingProvider;
  vector: FakeVectorIndex;
  deps: SearchDependencies;
}> {
  const testDb = new TestD1();
  const db = testDb.asD1();
  const provider = new FakeEmbeddingProvider();
  const vector = new FakeVectorIndex();

  await createEntities(db, "project", [
    {
      name: "BuffyMind",
      entityType: "project",
      observations: [
        "Il progetto usa PostgreSQL come database relazionale.",
        "La ricerca semantica usa embedding vettoriali con Vectorize.",
        "Il deploy avviene su Cloudflare Workers con D1.",
      ],
    },
  ]);
  await createEntities(db, "personal", [
    {
      name: "Profilo utente",
      entityType: "person",
      observations: ["Vive a Milano.", "Preferisce risposte brevi."],
    },
  ]);

  await processVectorSync({
    db,
    vectorIndex: vector,
    embeddingProvider: provider,
    model: provider.model,
    dimensions: provider.dimensions,
    retryBaseMs: 0,
    upsertLimit: 20,
  });

  const deps: SearchDependencies = {
    db,
    semanticEnabled: true,
    embeddingProvider: provider,
    vectorIndex: vector,
    minScore: 0.35,
    vectorizeTimeoutMs: 1000,
    rrfK: 60,
  };
  return { testDb, db, provider, vector, deps };
}

describe("semantic search", () => {
  it("returns relevant observations with rank, score and retrieval method", async () => {
    const { testDb, db, provider, vector } = await setup();
    const results = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.35,
        vectorizeTimeoutMs: 1000,
      },
      { query: "dove sono salvati i dati strutturati?", scope: "project", limit: 5 },
    );
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].content).toContain("PostgreSQL");
    expect(results[0].scope).toBe("project");
    expect(results[0].rank).toBe(1);
    expect(results[0].retrieval).toBe("semantic");
    expect(results[0].score).toBeGreaterThan(0);
    expect(results[0].score).toBeLessThanOrEqual(1);
    testDb.close();
  });

  it("enforces scope with namespaces and rejects out-of-scope results", async () => {
    const { testDb, db, provider, vector } = await setup();
    const results = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.35,
        vectorizeTimeoutMs: 1000,
      },
      { query: "PostgreSQL database", scope: "personal", limit: 5 },
    );
    expect(results).toEqual([]);
    const project = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.35,
        vectorizeTimeoutMs: 1000,
      },
      { query: "PostgreSQL database", limit: 5 },
    );
    expect(project.every((result) => result.scope === "project")).toBe(true);
    testDb.close();
  });

  it("never returns an observation deleted from D1 even while its vector still exists", async () => {
    const { testDb, db, provider, vector } = await setup();
    expect(vector.countVectors()).toBeGreaterThan(0);
    await deleteObservations(db, "project", [
      { entityName: "BuffyMind", observations: ["Il progetto usa PostgreSQL come database relazionale."] },
    ]);
    // Vectorize deletion is pending; the stale vector is still in the fake index.
    expect(vector.countVectors()).toBeGreaterThan(4);
    const results = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.2,
        vectorizeTimeoutMs: 1000,
      },
      { query: "PostgreSQL database relazionale", scope: "project", limit: 5 },
    );
    expect(results.some((result) => result.content.includes("PostgreSQL"))).toBe(false);
    testDb.close();
  });

  it("ignores vectors from another embedding model version", async () => {
    const { testDb, db, provider, vector } = await setup();
    const newProvider = new FakeEmbeddingProvider({ model: "fake-concepts-v2" });
    const results = await semanticSearch(
      {
        db,
        embeddingProvider: newProvider,
        vectorIndex: vector,
        minScore: 0,
        vectorizeTimeoutMs: 1000,
      },
      { query: "PostgreSQL database", scope: "project", limit: 5 },
    );
    expect(results).toEqual([]);
    expect(provider.model).not.toBe(newProvider.model);
    testDb.close();
  });

  it("applies the minimum similarity threshold and can return no results", async () => {
    const { testDb, db, provider, vector } = await setup();
    const none = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.35,
        vectorizeTimeoutMs: 1000,
      },
      { query: "ricetta della torta al cioccolato", limit: 5 },
    );
    expect(none).toEqual([]);
    const highThreshold = await semanticSearch(
      {
        db,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 1,
        vectorizeTimeoutMs: 1000,
      },
      { query: "PostgreSQL database", scope: "project", limit: 5 },
    );
    expect(highThreshold).toEqual([]);
    testDb.close();
  });

  it("stores no observation text in vector metadata", async () => {
    const { testDb, vector } = await setup();
    for (const map of vector.namespaces.values()) {
      for (const stored of map.values()) {
        const serialized = JSON.stringify(stored.metadata ?? {});
        expect(serialized).not.toContain("PostgreSQL");
        expect(serialized).not.toContain("Milano");
        expect(Object.keys(stored.metadata ?? {}).sort()).toEqual([
          "contentHash",
          "model",
          "observationId",
          "scope",
        ]);
      }
    }
    testDb.close();
  });

  it("raises an error when the provider or vector index is unavailable", async () => {
    const { testDb, db, provider, vector } = await setup();
    const failingProvider = Object.assign(provider, { failEmbed: true });
    await expect(
      semanticSearch(
        {
          db,
          embeddingProvider: failingProvider,
          vectorIndex: vector,
          minScore: 0.35,
          vectorizeTimeoutMs: 1000,
        },
        { query: "database", scope: "project", limit: 5 },
      ),
    ).rejects.toBeInstanceOf(SemanticSearchUnavailableError);

    const failingVector = new FakeVectorIndex();
    failingVector.failQuery = true;
    await expect(
      semanticSearch(
        {
          db,
          embeddingProvider: provider,
          vectorIndex: failingVector,
          minScore: 0.35,
          vectorizeTimeoutMs: 1000,
        },
        { query: "database", scope: "project", limit: 5 },
      ),
    ).rejects.toBeInstanceOf(SemanticSearchUnavailableError);

    await expect(
      semanticSearch(
        {
          db,
          embeddingProvider: null,
          vectorIndex: null,
          minScore: 0.35,
          vectorizeTimeoutMs: 1000,
        },
        { query: "database", limit: 5 },
      ),
    ).rejects.toBeInstanceOf(SemanticSearchUnavailableError);
    testDb.close();
  });

  it("times out slow vector queries and reports semantic unavailability", async () => {
    const { testDb, db, provider, vector } = await setup();
    vector.queryDelayMs = 50;
    await expect(
      semanticSearch(
        {
          db,
          embeddingProvider: provider,
          vectorIndex: vector,
          minScore: 0.35,
          vectorizeTimeoutMs: 5,
        },
        { query: "database", scope: "project", limit: 5 },
      ),
    ).rejects.toBeInstanceOf(SemanticSearchUnavailableError);
    testDb.close();
  });
});

describe("hybrid search and fallback", () => {
  it("fuses keyword and semantic results with RRF and deduplicates", async () => {
    const { testDb, deps } = await setup();
    const response = await searchMemory(deps, {
      query: "PostgreSQL database relazionale",
      scope: "project",
      mode: "hybrid",
      limit: 5,
    });
    expect(response.requestedMode).toBe("hybrid");
    expect(response.usedMode).toBe("hybrid");
    expect(response.fallback).toBe(false);
    expect(response.results.length).toBeGreaterThan(0);
    const uniqueIds = new Set(response.results.map((item) => item.observationId));
    expect(uniqueIds.size).toBe(response.results.length);
    expect(response.results[0].retrieval).toBe("hybrid");
    expect(response.results[0].matches?.keyword?.rank).toBeGreaterThanOrEqual(1);
    expect(response.results[0].matches?.semantic?.rank).toBeGreaterThanOrEqual(1);
    expect(response.results.map((item) => item.rank)).toEqual(
      response.results.map((_, index) => index + 1),
    );
    testDb.close();
  });

  it("falls back to keyword search when semantic is unavailable in hybrid mode", async () => {
    const { testDb, db } = await setup();
    const failingProvider = new FakeEmbeddingProvider();
    failingProvider.failEmbed = true;
    const vector = new FakeVectorIndex();
    const deps: SearchDependencies = {
      db,
      semanticEnabled: true,
      embeddingProvider: failingProvider,
      vectorIndex: vector,
      minScore: 0.35,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };
    const response = await searchMemory(deps, {
      query: "PostgreSQL",
      scope: "project",
      mode: "hybrid",
      limit: 5,
    });
    expect(response.usedMode).toBe("keyword");
    expect(response.fallback).toBe(true);
    expect(response.fallbackReason).toBe("semantic_unavailable");
    expect(response.results).toHaveLength(1);
    expect(response.results[0].retrieval).toBe("keyword");

    // Semantic mode is explicit and reports the failure.
    await expect(
      searchMemory(deps, { query: "PostgreSQL", mode: "semantic", limit: 5 }),
    ).rejects.toBeInstanceOf(SemanticSearchUnavailableError);
    testDb.close();
  });

  it("works without Vectorize/AI bindings (hybrid degrades to keyword)", async () => {
    const { testDb, db } = await setup();
    const deps: SearchDependencies = {
      db,
      semanticEnabled: false,
      embeddingProvider: null,
      vectorIndex: null,
      minScore: 0.35,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };
    const response = await searchMemory(deps, {
      query: "PostgreSQL",
      mode: "hybrid",
      limit: 5,
    });
    expect(response.usedMode).toBe("keyword");
    expect(response.fallback).toBe(true);
    expect(response.fallbackReason).toBe("semantic_disabled");
    expect(response.results).toHaveLength(1);

    const keyword = await searchMemory(deps, {
      query: "PostgreSQL",
      mode: "keyword",
      limit: 5,
    });
    expect(keyword.usedMode).toBe("keyword");
    expect(keyword.fallback).toBe(false);
    testDb.close();
  });

  it("returns empty results when nothing is relevant", async () => {
    const { testDb, deps } = await setup();
    const response = await searchMemory(deps, {
      query: "ricetta della torta al cioccolato",
      mode: "hybrid",
      limit: 5,
    });
    expect(response.results).toEqual([]);
    expect(response.usedMode).toBe("hybrid");
    testDb.close();
  });

  it("respects the scope on all modes", async () => {
    const { testDb, deps } = await setup();
    for (const mode of ["keyword", "semantic", "hybrid"] as const) {
      const personal = await searchMemory(deps, {
        query: "PostgreSQL database",
        scope: "personal",
        mode,
        limit: 5,
      });
      expect(personal.results.every((item) => item.scope === "personal")).toBe(true);
      const project = await searchMemory(deps, {
        query: "PostgreSQL database",
        scope: "project",
        mode,
        limit: 5,
      });
      expect(project.results.length).toBeGreaterThan(0);
      expect(project.results.every((item) => item.scope === "project")).toBe(true);
    }
    testDb.close();
  });
});
