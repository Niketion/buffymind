import { describe, expect, it } from "vitest";
import { createEntities } from "../src/db";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import type { SearchMode, SearchResponse } from "../src/search/types";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";
import { EVAL_OBSERVATIONS, EVAL_QUERIES } from "./eval/retrievalDataset";

interface ModeMetrics {
  precisionAt5: number;
  recallAt5: number;
  mrr: number;
  answerableQueries: number;
  negativeCorrect: number;
  negativeTotal: number;
  scopeViolations: number;
}

function computeMetrics(
  responses: { query: (typeof EVAL_QUERIES)[number]; response: SearchResponse }[],
  mode: SearchMode,
): ModeMetrics {
  let precisionSum = 0;
  let recallSum = 0;
  let mrrSum = 0;
  let answerable = 0;
  let negativeCorrect = 0;
  let negativeTotal = 0;
  let scopeViolations = 0;

  for (const { query, response } of responses) {
    if (query.scope) {
      scopeViolations += response.results.filter((item) => item.scope !== query.scope).length;
    }
    if (query.relevant.length === 0) {
      negativeTotal++;
      if (response.results.length === 0) negativeCorrect++;
      continue;
    }
    answerable++;
    const relevant = new Set(query.relevant);
    const top5 = response.results.slice(0, 5);
    const hits = top5.filter((item) => relevant.has(item.content)).length;
    precisionSum += hits / 5;
    recallSum += hits / relevant.size;
    const firstRelevantIndex = top5.findIndex((item) => relevant.has(item.content));
    mrrSum += firstRelevantIndex >= 0 ? 1 / (firstRelevantIndex + 1) : 0;
  }

  return {
    precisionAt5: answerable ? precisionSum / answerable : 0,
    recallAt5: answerable ? recallSum / answerable : 0,
    mrr: answerable ? mrrSum / answerable : 0,
    answerableQueries: answerable,
    negativeCorrect,
    negativeTotal,
    scopeViolations,
  };
}

function round(value: number): string {
  return value.toFixed(3);
}

describe("retrieval evaluation (simulated embedding provider)", () => {
  it("compares keyword, semantic and hybrid search with Precision@5, Recall@5 and MRR", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();

    for (const scope of ["personal", "professional", "project"] as const) {
      const grouped = new Map<string, { entityType: string; observations: string[] }>();
      for (const observation of EVAL_OBSERVATIONS.filter((item) => item.scope === scope)) {
        const key = `${observation.entityName}\u0000${observation.entityType}`;
        const bundle = grouped.get(key) ?? { entityType: observation.entityType, observations: [] };
        bundle.observations.push(observation.content);
        grouped.set(key, bundle);
      }
      await createEntities(
        db,
        scope,
        [...grouped.entries()].map(([key, value]) => ({
          name: key.split("\u0000")[0],
          entityType: value.entityType,
          observations: value.observations,
        })),
      );
    }

    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      upsertLimit: 50,
    });
    expect(vector.countVectors()).toBe(EVAL_OBSERVATIONS.length);

    const deps: SearchDependencies = {
      db,
      semanticEnabled: true,
      embeddingProvider: provider,
      vectorIndex: vector,
      minScore: 0.35,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };

    const resultsByMode = new Map<SearchMode, ModeMetrics>();
    const table: { mode: SearchMode; metrics: ModeMetrics }[] = [];
    for (const mode of ["keyword", "semantic", "hybrid"] as const) {
      const responses: { query: (typeof EVAL_QUERIES)[number]; response: SearchResponse }[] = [];
      for (const query of EVAL_QUERIES) {
        const response = await searchMemory(deps, {
          query: query.query,
          ...(query.scope ? { scope: query.scope } : {}),
          mode,
          limit: 5,
        });
        responses.push({ query, response });
      }
      const metrics = computeMetrics(responses, mode);
      resultsByMode.set(mode, metrics);
      table.push({ mode, metrics });
    }

    console.log("\nRetrieval evaluation (synthetic dataset, simulated embedding provider):");
    console.log("mode      | P@5   | R@5   | MRR   | negative OK | scope violations");
    for (const { mode, metrics } of table) {
      console.log(
        `${mode.padEnd(9)} | ${round(metrics.precisionAt5)} | ${round(metrics.recallAt5)} | ${round(metrics.mrr)} | ${metrics.negativeCorrect}/${metrics.negativeTotal}         | ${metrics.scopeViolations}`,
      );
    }

    const keyword = resultsByMode.get("keyword")!;
    const semantic = resultsByMode.get("semantic")!;
    const hybrid = resultsByMode.get("hybrid")!;

    expect(keyword.scopeViolations).toBe(0);
    expect(semantic.scopeViolations).toBe(0);
    expect(hybrid.scopeViolations).toBe(0);
    expect(keyword.negativeCorrect).toBe(keyword.negativeTotal);
    expect(semantic.negativeCorrect).toBe(semantic.negativeTotal);
    expect(hybrid.negativeCorrect).toBe(hybrid.negativeTotal);

    // The simulated concept provider models synonyms/paraphrases that BM25
    // cannot match, while hybrid keeps exact technical matches from keyword.
    expect(semantic.recallAt5).toBeGreaterThan(keyword.recallAt5);
    expect(hybrid.recallAt5).toBeGreaterThanOrEqual(keyword.recallAt5);
    expect(hybrid.mrr).toBeGreaterThan(keyword.mrr);
    expect(hybrid.mrr).toBeGreaterThanOrEqual(semantic.mrr - 0.05);
    testDb.close();
  });
});
