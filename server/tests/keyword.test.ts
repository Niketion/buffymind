import { describe, expect, it } from "vitest";
import { createEntities, addObservations, deleteObservations, importJsonl } from "../src/db";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { buildFtsMatchQuery, keywordSearch } from "../src/search/keyword";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

describe("FTS5 keyword search", () => {
  it("builds a quoted OR query and removes stopwords", () => {
    expect(buildFtsMatchQuery("Qual è il database relazionale usato?")).toBe(
      '"database" OR "relazionale" OR "usato"',
    );
    expect(buildFtsMatchQuery("the and of")).toBeNull();
    expect(buildFtsMatchQuery("   ")).toBeNull();
  });

  it("keeps technical terms, identifiers and FTS operators harmless", () => {
    const query = buildFtsMatchQuery('bge-m3 pump.fun.meter D1 AI " OR NEAR*');
    expect(query).not.toBeNull();
    expect(query).toContain('"bge-m3"');
    expect(query).toContain('"pump.fun.meter"');
    expect(query).toContain('"D1"');
    expect(query).toContain('"AI"');
    // Stopword "OR" is dropped and "NEAR*" is treated as a quoted literal term.
    expect(query).toContain('"NEAR"');
    expect(query).not.toContain(" OR NEAR");
  });

  it("does not throw on FTS syntax injection strings", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "BuffyMind", entityType: "project", observations: ["Use PostgreSQL for storage."] },
    ]);
    for (const hostile of ['" OR ""', "foo NEAR/2 bar", "col:value", "AND OR NOT", "prefix*", "^start"]) {
      const results = await keywordSearch(db, { query: hostile, limit: 5 });
      expect(Array.isArray(results)).toBe(true);
    }
    testDb.close();
  });

  it("ranks with BM25, filters by scope and keeps technical matches exact", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: [
          "The project stores memory in Cloudflare D1.",
          "PostgreSQL is used for local examples only.",
          "Search uses bge-m3 embeddings in Vectorize.",
        ],
      },
    ]);
    await createEntities(db, "personal", [
      {
        name: "Preferences",
        entityType: "note",
        observations: ["Prefers PostgreSQL for personal side projects."],
      },
    ]);

    const projectResults = await keywordSearch(db, { query: "PostgreSQL", scope: "project", limit: 5 });
    expect(projectResults).toHaveLength(1);
    expect(projectResults[0].scope).toBe("project");
    expect(projectResults[0].content).toContain("PostgreSQL");
    expect(projectResults[0].rank).toBe(1);
    expect(projectResults[0].retrieval).toBe("keyword");
    expect(projectResults[0].score).toBeGreaterThanOrEqual(0);

    const allScopes = await keywordSearch(db, { query: "PostgreSQL", limit: 5 });
    expect(allScopes).toHaveLength(2);
    expect(new Set(allScopes.map((result) => result.scope))).toEqual(new Set(["project", "personal"]));

    const exact = await keywordSearch(db, { query: "bge-m3", scope: "project", limit: 5 });
    expect(exact).toHaveLength(1);
    expect(exact[0].content).toContain("bge-m3");

    // More matching terms in a shorter observation ranks higher with BM25.
    await createEntities(db, "professional", [
      {
        name: "Notes",
        entityType: "note",
        observations: [
          "Vitest pipeline tests run on every change.",
          "Vitest pipeline tests use fixture data and a synthetic suite for Vitest.",
        ],
      },
    ]);
    const ranked = await keywordSearch(db, {
      query: "Vitest pipeline fixture",
      scope: "professional",
      limit: 5,
    });
    expect(ranked).toHaveLength(2);
    expect(ranked[0].content).toContain("fixture data");
    expect(ranked[1].rank).toBe(2);

    // Diacritics are folded by the unicode61 tokenizer.
    await addObservations(db, "personal", [
      { entityName: "Preferences", contents: ["Vive a Città di Castello."] },
    ]);
    const accent = await keywordSearch(db, { query: "citta", scope: "personal", limit: 5 });
    expect(accent.some((result) => result.content.includes("Città"))).toBe(true);

    // Stopword-only queries produce no results, not errors.
    expect(await keywordSearch(db, { query: "what is the", limit: 5 })).toEqual([]);
    testDb.close();
  });

  it("stays synchronized through delete and import replace", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "DB", entityType: "technology", observations: ["PostgreSQL relational database."] },
    ]);
    expect(await keywordSearch(db, { query: "PostgreSQL", limit: 5 })).toHaveLength(1);

    await deleteObservations(db, "project", [
      { entityName: "DB", observations: ["PostgreSQL relational database."] },
    ]);
    expect(await keywordSearch(db, { query: "PostgreSQL", limit: 5 })).toEqual([]);

    await importJsonl(
      db,
      "project",
      '{"type":"entity","name":"Cache","entityType":"technology","observations":["Redis cache layer."]}\n',
      "merge",
    );
    expect(await keywordSearch(db, { query: "Redis", limit: 5 })).toHaveLength(1);

    await importJsonl(
      db,
      "project",
      '{"type":"entity","name":"New","entityType":"note","observations":["Vectorize semantic index."]}\n',
      "replace",
    );
    expect(await keywordSearch(db, { query: "Redis", limit: 5 })).toEqual([]);
    expect(await keywordSearch(db, { query: "Vectorize", limit: 5 })).toHaveLength(1);
    testDb.close();
  });
});

describe("hybrid keyword gating", () => {
  function deps(
    db: D1Database,
    provider: FakeEmbeddingProvider,
    vector: FakeVectorIndex,
    minScore = 0.45,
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

  it("drops single-term keyword matches for negative multi-token queries when semantic is empty", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: [
          "Il progetto usa PostgreSQL come database relazionale.",
          "Il sistema di backup usa Redis per la cache.",
        ],
      },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex(); // No indexed vectors: semantic results are [].
    const searchDeps = deps(db, provider, vector);

    for (const query of ["progetto ricetta cioccolato", "progetto sistema"]) {
      const hybrid = await searchMemory(searchDeps, {
        query,
        scope: "project",
        mode: "hybrid",
        limit: 5,
      });
      expect(hybrid.usedMode).toBe("hybrid");
      expect(hybrid.results).toEqual([]);
    }

    // Pure keyword mode keeps the OR/BM25 behavior.
    const keyword = await searchMemory(searchDeps, {
      query: "progetto ricetta cioccolato",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(keyword.results).toHaveLength(1);

    // Fallback without semantic bindings keeps the keyword behavior.
    const fallback = await searchMemory(
      { ...searchDeps, semanticEnabled: false, embeddingProvider: null, vectorIndex: null },
      { query: "progetto ricetta cioccolato", scope: "project", mode: "hybrid", limit: 5 },
    );
    expect(fallback.usedMode).toBe("keyword");
    expect(fallback.fallback).toBe(true);
    expect(fallback.results).toHaveLength(1);
    testDb.close();
  });

  it("keeps single-token and exact identifier matches", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: [
          "Il progetto usa PostgreSQL come database relazionale.",
          "Le operazioni sync_index richiedono MCP_ADMIN_TOKEN.",
          "Il modello bge-m3 genera embedding a 1024 dimensioni.",
        ],
      },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const searchDeps = deps(db, provider, vector);

    for (const query of ["PostgreSQL", "sync_index", "bge-m3"]) {
      const response = await searchMemory(searchDeps, {
        query,
        scope: "project",
        mode: "hybrid",
        limit: 5,
      });
      expect(response.usedMode).toBe("hybrid");
      expect(response.results.length).toBeGreaterThan(0);
    }

    const identifierWithExtraTerm = await searchMemory(searchDeps, {
      query: "errore sync_index",
      scope: "project",
      mode: "hybrid",
      limit: 5,
    });
    expect(identifierWithExtraTerm.results[0]?.content).toContain("sync_index");
    testDb.close();
  });

  it("preserves positive multi-token recall and keeps weak keyword matches below semantic results", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      {
        name: "BuffyMind",
        entityType: "project",
        observations: [
          "Il progetto usa PostgreSQL come database relazionale.",
          "Il progetto è attivo.",
          "La ricerca semantica usa embedding vettoriali con Vectorize.",
        ],
      },
    ]);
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
    const searchDeps = deps(db, provider, vector);

    const positive = await searchMemory(searchDeps, {
      query: "database relazionale PostgreSQL",
      scope: "project",
      mode: "hybrid",
      limit: 5,
    });
    expect(positive.results.some((item) => item.content.includes("PostgreSQL"))).toBe(true);

    const semanticFirst = await searchMemory(searchDeps, {
      query: "progetto similarità",
      scope: "project",
      mode: "hybrid",
      limit: 5,
    });
    expect(semanticFirst.results.length).toBeGreaterThan(0);
    expect(semanticFirst.results[0]?.content).toContain("vettoriali");
    expect(semanticFirst.results.some((item) => item.content === "Il progetto è attivo.")).toBe(false);
    testDb.close();
  });
});
