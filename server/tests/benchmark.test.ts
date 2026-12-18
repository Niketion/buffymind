import { describe, expect, it } from "vitest";
import { createEntities } from "../src/db";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import type { SearchMode } from "../src/search/types";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";
import dataset from "./eval/benchmark-dataset.json";
import { computeMetrics, type BenchmarkObservation, type BenchmarkQuery } from "./eval/metrics";

const observations = dataset.observations as BenchmarkObservation[];
const queries = dataset.queries as BenchmarkQuery[];
const REQUIRED_CATEGORIES = [
  "personal_preference",
  "professional",
  "project_decision",
  "technical_id",
  "proper_name",
  "en",
  "cross_language",
  "synonym",
  "paraphrase",
  "negation",
  "contradictory",
  "ambiguous",
  "negative",
];

function round(value: number): string {
  return value.toFixed(3);
}

async function buildIndex() {
  const testDb = new TestD1();
  const db = testDb.asD1();
  const provider = new FakeEmbeddingProvider();
  const vector = new FakeVectorIndex();
  for (const scope of ["personal", "professional", "project"] as const) {
    const grouped = new Map<string, { entityType: string; observations: string[] }>();
    for (const observation of observations.filter((item) => item.scope === scope)) {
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
    upsertLimit: 100,
  });
  expect(vector.countVectors()).toBe(observations.length);
  const deps: SearchDependencies = {
    db,
    semanticEnabled: true,
    embeddingProvider: provider,
    vectorIndex: vector,
    minScore: 0.35,
    vectorizeTimeoutMs: 1000,
    rrfK: 60,
  };
  return { testDb, deps };
}

async function evaluate(
  deps: SearchDependencies,
  subset: BenchmarkQuery[],
  mode: SearchMode,
  minScore?: number,
): Promise<ReturnType<typeof computeMetrics>> {
  const runDeps = minScore === undefined ? deps : { ...deps, minScore };
  const responses = [];
  for (const query of subset) {
    const response = await searchMemory(runDeps, {
      query: query.query,
      ...(query.scope ? { scope: query.scope } : {}),
      mode,
      limit: 5,
    });
    responses.push({ query, results: response.results });
  }
  return computeMetrics(responses);
}

describe("retrieval benchmark dataset and metrics", () => {
  it("has at least 100 queries, disjoint calibration/evaluation splits and verifiable ground truth", () => {
    expect(queries.length).toBeGreaterThanOrEqual(100);
    const calibration = queries.filter((query) => query.split === "calibration");
    const evaluation = queries.filter((query) => query.split === "evaluation");
    expect(calibration.length).toBeGreaterThanOrEqual(30);
    expect(evaluation.length).toBeGreaterThanOrEqual(60);
    expect(new Set(queries.map((query) => query.id)).size).toBe(queries.length);
    const calibrationText = new Set(calibration.map((query) => query.query.trim().toLowerCase()));
    expect(evaluation.some((query) => calibrationText.has(query.query.trim().toLowerCase()))).toBe(false);
    expect(new Set(queries.map((query) => query.category))).toEqual(new Set(REQUIRED_CATEGORIES));

    const contents = new Set(observations.map((item) => item.content));
    expect(contents.size).toBe(observations.length);
    for (const query of queries) {
      for (const relevant of query.relevant) {
        expect(contents.has(relevant), `missing ground truth for ${query.id}: ${relevant}`).toBe(true);
      }
      if (query.category === "negative") expect(query.relevant).toEqual([]);
    }
    expect(queries.some((query) => query.scope === undefined)).toBe(true);
    for (const scope of ["personal", "professional", "project"]) {
      expect(queries.some((query) => query.scope === scope)).toBe(true);
    }
  });

  it("computes Precision@k, Recall@k, MRR, NDCG@5, false positive rate and scope violations correctly", () => {
    const q: BenchmarkQuery = {
      id: "synthetic",
      split: "evaluation",
      category: "paraphrase",
      query: "x",
      scope: "project",
      relevant: ["A", "B"],
    };
    const metrics = computeMetrics([
      {
        query: q,
        results: [
          { content: "B", scope: "project" },
          { content: "X", scope: "project" },
          { content: "A", scope: "personal" },
        ],
      },
      {
        query: { ...q, id: "neg", relevant: [] },
        results: [{ content: "noise", scope: "project" }],
      },
    ]);
    expect(metrics.answerableQueries).toBe(1);
    expect(metrics.negativeQueries).toBe(1);
    expect(metrics.precisionAt1).toBeCloseTo(1, 6);
    expect(metrics.precisionAt3).toBeCloseTo(2 / 3, 6);
    expect(metrics.precisionAt5).toBeCloseTo(2 / 5, 6);
    expect(metrics.recallAt1).toBeCloseTo(0.5, 6);
    expect(metrics.recallAt3).toBeCloseTo(1, 6);
    expect(metrics.mrr).toBeCloseTo(1, 6);
    const dcg = 1 + 1 / Math.log2(4);
    const idcg = 1 + 1 / Math.log2(3);
    expect(metrics.ndcgAt5).toBeCloseTo(dcg / idcg, 6);
    expect(metrics.falsePositiveRate).toBe(1);
    expect(metrics.scopeViolations).toBe(1);
  });

  it("compares keyword, semantic and hybrid search across threshold configurations (simulated provider)", async () => {
    const { testDb, deps } = await buildIndex();
    const evaluation = queries.filter((query) => query.split === "evaluation");
    const calibration = queries.filter((query) => query.split === "calibration");

    console.log("\nBenchmark (synthetic dataset, simulated embedding provider - NOT BGE-M3):");
    console.log("evaluation split, threshold 0.35");
    console.log("mode      | P@1   | P@3   | P@5   | R@1   | R@3   | R@5   | MRR   | NDCG@5 | FPR   | scope viol.");
    const baseline: Record<string, ReturnType<typeof computeMetrics>> = {};
    for (const mode of ["keyword", "semantic", "hybrid"] as const) {
      const metrics = await evaluate(deps, evaluation, mode, 0.35);
      baseline[mode] = metrics;
      console.log(
        `${mode.padEnd(9)} | ${round(metrics.precisionAt1)} | ${round(metrics.precisionAt3)} | ${round(metrics.precisionAt5)} | ${round(metrics.recallAt1)} | ${round(metrics.recallAt3)} | ${round(metrics.recallAt5)} | ${round(metrics.mrr)} | ${round(metrics.ndcgAt5)}  | ${round(metrics.falsePositiveRate)} | ${metrics.scopeViolations}`,
      );
    }

    console.log("\nCalibration split, threshold 0.35 (kept separate from evaluation):");
    for (const mode of ["keyword", "semantic", "hybrid"] as const) {
      const metrics = await evaluate(deps, calibration, mode, 0.35);
      console.log(
        `${mode.padEnd(9)} | P@5 ${round(metrics.precisionAt5)} | R@5 ${round(metrics.recallAt5)} | MRR ${round(metrics.mrr)} | NDCG@5 ${round(metrics.ndcgAt5)} | FPR ${round(metrics.falsePositiveRate)} | scope ${metrics.scopeViolations}`,
      );
    }

    console.log("\nEvaluation split, semantic threshold sweep:");
    console.log("threshold | semantic R@5 | semantic MRR | hybrid R@5 | hybrid MRR | hybrid NDCG@5 | hybrid FPR");
    for (const threshold of [0.2, 0.3, 0.35, 0.45, 0.6]) {
      const semantic = await evaluate(deps, evaluation, "semantic", threshold);
      const hybrid = await evaluate(deps, evaluation, "hybrid", threshold);
      console.log(
        `${threshold.toFixed(2).padEnd(9)} | ${round(semantic.recallAt5).padEnd(12)} | ${round(semantic.mrr).padEnd(12)} | ${round(hybrid.recallAt5).padEnd(10)} | ${round(hybrid.mrr).padEnd(10)} | ${round(hybrid.ndcgAt5).padEnd(13)} | ${round(hybrid.falsePositiveRate)}`,
      );
      expect(semantic.scopeViolations).toBe(0);
      expect(hybrid.scopeViolations).toBe(0);
      for (const value of [
        semantic.precisionAt1,
        semantic.precisionAt5,
        semantic.recallAt5,
        semantic.mrr,
        semantic.ndcgAt5,
        semantic.falsePositiveRate,
        hybrid.precisionAt1,
        hybrid.precisionAt5,
        hybrid.recallAt5,
        hybrid.mrr,
        hybrid.ndcgAt5,
        hybrid.falsePositiveRate,
      ]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }

    expect(baseline.keyword.scopeViolations).toBe(0);
    expect(baseline.semantic.scopeViolations).toBe(0);
    expect(baseline.hybrid.scopeViolations).toBe(0);
    expect(baseline.keyword.recallAt5).toBeGreaterThan(0);
    // On this dataset BM25 is strong on lexical queries; hybrid must keep at
    // least the keyword recall and add semantic coverage.
    expect(baseline.hybrid.recallAt5).toBeGreaterThanOrEqual(baseline.keyword.recallAt5);
    expect(baseline.hybrid.recallAt5).toBeGreaterThanOrEqual(baseline.semantic.recallAt5);
    // Simulated lexical matching can hit a negative query (for example "tempo");
    // keep the false positive rate bounded rather than requiring zero.
    expect(baseline.keyword.falsePositiveRate).toBeLessThan(0.2);
    const highThreshold = await evaluate(deps, evaluation, "semantic", 0.6);
    expect(highThreshold.recallAt5).toBeLessThan(baseline.semantic.recallAt5);
    testDb.close();
  });
});
