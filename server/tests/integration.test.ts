import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { createEntities, importJsonl, readGraph, toJsonl } from "../src/db";
import { CloudflareEmbeddingProvider } from "../src/embeddings/cloudflare";
import { EmbeddingUnavailableError } from "../src/embeddings/provider";
import { enqueueRebuildVectors, getIndexStatus } from "../src/indexing/reindex";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory } from "../src/search/hybrid";
import { createCloudflareVectorIndex } from "../src/search/vectorize";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

describe("integration: D1, FTS5, vector sync, import/export", () => {
  it("indexes imported JSONL in merge and replace modes and keeps export format unchanged", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const analysis = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      upsertLimit: 20,
    };

    const jsonl = [
      JSON.stringify({
        type: "entity",
        name: "PostgreSQL",
        entityType: "technology",
        observations: ["Relational database used in the example project."],
      }),
      JSON.stringify({
        type: "entity",
        name: "Redis",
        entityType: "technology",
        observations: ["In-memory cache."],
      }),
      JSON.stringify({ type: "relation", from: "Redis", to: "PostgreSQL", relationType: "complements" }),
    ].join("\n");

    const merged = await importJsonl(db, "project", jsonl, "merge");
    expect(merged).toEqual({ entities: 2, observations: 2, relations: 1, skippedLines: 0 });
    const mergedExport = toJsonl(await readGraph(db, "project"));
    expect(mergedExport).toContain('"type":"entity"');
    expect(mergedExport).not.toContain("scope");
    expect(mergedExport).not.toContain("vector");

    await processVectorSync(analysis);
    expect(vector.countVectors()).toBe(2);

    const replacement =
      '{"type":"entity","name":"Vectorize","entityType":"technology","observations":["Vector index for semantic search."]}\n';
    const replaced = await importJsonl(db, "project", replacement, "replace");
    expect(replaced.entities).toBe(1);

    // FTS and vector queues are updated by D1 triggers immediately.
    const keyword = await searchMemory(
      {
        db,
        semanticEnabled: true,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.35,
        vectorizeTimeoutMs: 1000,
        rrfK: 60,
      },
      { query: "Redis", scope: "project", mode: "keyword", limit: 5 },
    );
    expect(keyword.results).toEqual([]);
    const pending = await processVectorSync(analysis);
    expect(pending.deletes).toBe(2);
    expect(pending.upserts).toBe(1);
    expect(vector.countVectors()).toBe(1);
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 1 });
    testDb.close();
  });

  it("reports index status and rebuild counts without leaking memory content", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    await createEntities(db, "project", [
      { name: "BuffyMind", entityType: "project", observations: ["Observation about PostgreSQL."] },
    ]);
    const config = loadConfig({
      DB: db,
      EMBEDDING_MODEL: provider.model,
      EMBEDDING_DIMENSIONS: String(provider.dimensions),
    });
    const before = await getIndexStatus(db, config);
    expect(before.observations).toBe(1);
    expect(before.indexed).toBe(0);
    expect(before.pendingUpserts).toBe(1);

    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    });
    const after = await getIndexStatus(db, config);
    expect(after.indexed).toBe(1);
    expect(after.pendingUpserts).toBe(0);
    expect(JSON.stringify(after)).not.toContain("PostgreSQL");

    await enqueueRebuildVectors(db, { scope: "project" });
    const rebuilt = await getIndexStatus(db, config, "project");
    expect(rebuilt.indexed).toBe(0);
    expect(rebuilt.pendingUpserts).toBe(1);
    testDb.close();
  });

  it("returns observation-level results with the requested fields", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    await createEntities(db, "project", [
      { name: "BuffyMind", entityType: "project", observations: ["Uses PostgreSQL for the knowledge graph."] },
    ]);
    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    });
    const response = await searchMemory(
      {
        db,
        semanticEnabled: true,
        embeddingProvider: provider,
        vectorIndex: vector,
        minScore: 0.35,
        vectorizeTimeoutMs: 1000,
        rrfK: 60,
      },
      { query: "PostgreSQL", mode: "hybrid", limit: 5 },
    );
    expect(response.results[0]).toMatchObject({
      observationId: 1,
      content: "Uses PostgreSQL for the knowledge graph.",
      entityName: "BuffyMind",
      entityType: "project",
      scope: "project",
      rank: 1,
      retrieval: "hybrid",
    });
    expect(Object.keys(response.results[0])).toEqual(
      expect.arrayContaining(["observationId", "content", "entityName", "scope", "rank", "score", "retrieval"]),
    );
    testDb.close();
  });
});

describe("configuration and Cloudflare adapters", () => {
  it("loads defaults, feature flag and clamps invalid values", () => {
    const base = { DB: {} as D1Database };
    const defaults = loadConfig(base);
    expect(defaults.embeddingModel).toBe("@cf/baai/bge-m3");
    expect(defaults.embeddingDimensions).toBe(1024);
    expect(defaults.semanticBindingsPresent).toBe(false);
    expect(defaults.semanticEnabled).toBe(false);
    expect(defaults.semanticMinScore).toBe(0.35);
    expect(defaults.rrfK).toBe(60);

    const fakeAi = {} as Ai;
    const fakeVector = {} as VectorizeIndex;
    const enabled = loadConfig({ DB: base.DB, AI: fakeAi, VECTORIZE: fakeVector });
    expect(enabled.semanticEnabled).toBe(true);
    expect(enabled.semanticBindingsPresent).toBe(true);

    const disabled = loadConfig({
      DB: base.DB,
      AI: fakeAi,
      VECTORIZE: fakeVector,
      SEMANTIC_SEARCH_ENABLED: "false",
    });
    expect(disabled.semanticEnabled).toBe(false);

    const clamped = loadConfig({
      DB: base.DB,
      AI: fakeAi,
      VECTORIZE: fakeVector,
      SEMANTIC_MIN_SCORE: "5",
      EMBEDDING_BATCH_SIZE: "-3",
      EMBEDDING_TIMEOUT_MS: "not-a-number",
      EMBEDDING_MODEL: "  custom-model  ",
    });
    expect(clamped.semanticMinScore).toBe(1);
    expect(clamped.embeddingBatchSize).toBe(1);
    expect(clamped.embeddingTimeoutMs).toBe(8000);
    expect(clamped.embeddingModel).toBe("custom-model");
  });

  it("CloudflareEmbeddingProvider batches inputs, validates vectors and reports failures", async () => {
    const calls: string[][] = [];
    const fakeAi = {
      async run(_model: string, inputs: { text: string[] }) {
        calls.push(inputs.text);
        return { data: inputs.text.map(() => new Array(4).fill(0.5)) };
      },
    } as unknown as Ai;
    const provider = new CloudflareEmbeddingProvider(fakeAi, {
      model: "@cf/baai/bge-m3",
      dimensions: 4,
      timeoutMs: 100,
      batchSize: 2,
    });
    const vectors = await provider.embed(["a", "b", "c"]);
    expect(vectors).toHaveLength(3);
    expect(calls).toEqual([["a", "b"], ["c"]]);
    const query = await provider.embedQuery("hello");
    expect(query).toHaveLength(4);

    const badDims = new CloudflareEmbeddingProvider(
      { async run() { return { data: [[1, 2]] }; } } as unknown as Ai,
      { model: "m", dimensions: 4, timeoutMs: 100, batchSize: 2 },
    );
    await expect(badDims.embed(["x"])).rejects.toBeInstanceOf(EmbeddingUnavailableError);

    const failing = new CloudflareEmbeddingProvider(
      { async run() { throw new Error("quota exceeded"); } } as unknown as Ai,
      { model: "m", dimensions: 4, timeoutMs: 100, batchSize: 2 },
    );
    await expect(failing.embed(["x"])).rejects.toBeInstanceOf(EmbeddingUnavailableError);

    const slow = new CloudflareEmbeddingProvider(
      { async run() { return await new Promise(() => {}); } } as unknown as Ai,
      { model: "m", dimensions: 4, timeoutMs: 10, batchSize: 2 },
    );
    await expect(slow.embed(["x"])).rejects.toBeInstanceOf(EmbeddingUnavailableError);
  });

  it("createCloudflareVectorIndex maps query, upsert and delete calls", async () => {
    const calls: unknown[] = [];
    const binding = {
      async query(vector: number[], options: Record<string, unknown>) {
        calls.push({ op: "query", vector, options });
        return {
          matches: [{ id: "obs-1", score: 0.8, metadata: { observationId: 1, scope: "project", model: "m", contentHash: "h" } }],
          count: 1,
        };
      },
      async upsert(vectors: unknown[]) {
        calls.push({ op: "upsert", vectors });
      },
      async deleteByIds(ids: string[]) {
        calls.push({ op: "delete", ids });
      },
      async getByIds(ids: string[]) {
        calls.push({ op: "getByIds", ids });
        return [];
      },
    } as unknown as VectorizeIndex;
    const index = createCloudflareVectorIndex(binding);
    const query = await index.query([1, 0], { topK: 5, namespace: "project", returnMetadata: "all" });
    expect(query.matches[0]).toEqual({
      id: "obs-1",
      score: 0.8,
      metadata: { observationId: 1, scope: "project", model: "m", contentHash: "h" },
    });
    await index.upsert([{ id: "obs-2", values: [0, 1], namespace: "personal", metadata: { observationId: 2 } }]);
    await index.deleteByIds(["obs-1"]);
    expect(calls).toHaveLength(3);
  });
});
