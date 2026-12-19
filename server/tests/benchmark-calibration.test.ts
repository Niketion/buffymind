import { describe, expect, it } from "vitest";
import {
  applySemanticThreshold,
  gateKeywordResultsForHybrid,
  recalculateHybridResults,
  recalculateResultsForThreshold,
  type CalibrationItem,
} from "../../scripts/benchmark-calibration.mjs";
import { computeMetrics } from "./eval/metrics";
import {
  extractSignificantKeywordTerms,
  keywordTermMatchesText,
} from "../src/search/keyword";

const baseItems: CalibrationItem[] = [
  {
    observationId: 1,
    content: "alpha beta keyword first",
    entityName: "A",
    entityType: "note",
    scope: "project",
    rank: 1,
    score: 2.0,
  },
  {
    observationId: 2,
    content: "alpha beta shared match",
    entityName: "B",
    entityType: "note",
    scope: "project",
    rank: 2,
    score: 1.0,
  },
  {
    observationId: 3,
    content: "alpha semantic only",
    entityName: "C",
    entityType: "note",
    scope: "project",
    rank: 1,
    score: 0.9,
  },
  {
    observationId: 2,
    content: "alpha beta shared match",
    entityName: "B",
    entityType: "note",
    scope: "project",
    rank: 2,
    score: 0.4,
  },
  {
    observationId: 4,
    content: "beta semantic below threshold",
    entityName: "D",
    entityType: "note",
    scope: "project",
    rank: 3,
    score: 0.3,
  },
];

function items(ids: number[], kind: "keyword" | "semantic"): CalibrationItem[] {
  return ids.map((id, index) => ({
    ...baseItems.find((item) => item.observationId === id && item.rank === index + 1)!,
    rank: index + 1,
    score: kind === "semantic" ? [0.9, 0.4, 0.3][index] : [2.0, 1.0][index],
  }));
}

describe("benchmark threshold recalculation", () => {
  it("keeps keyword gating parity with the server", () => {
    const queries = ["alpha beta", "sync_index", "database relazionale del progetto", "usa PHP?"];
    const candidates = baseItems.slice(0, 4);
    for (const query of queries) {
      const terms = extractSignificantKeywordTerms(query);
      const expected =
        terms.length < 2
          ? candidates
          : candidates.filter((item) => {
              const text = `${item.entityName} ${item.content}`;
              const matched = terms.filter((term) => keywordTermMatchesText(term, text));
              return matched.length >= 2 || matched.some((term) => term.isIdentifier);
            });
      expect(gateKeywordResultsForHybrid(candidates, query).map((item) => item.observationId)).toEqual(
        expected.map((item) => item.observationId),
      );
    }
  });

  it("re-ranks semantic candidates compactly before fusion", () => {
    const semantic = items([3, 2, 4], "semantic");
    const filtered = applySemanticThreshold(semantic, 0.35);
    expect(filtered.map((item) => item.observationId)).toEqual([3, 2]);
    expect(filtered.map((item) => item.rank)).toEqual([1, 2]);
    const higher = applySemanticThreshold(semantic, 0.8);
    expect(higher.map((item) => item.observationId)).toEqual([3]);
    expect(higher[0].rank).toBe(1);
  });

  it("recalculates fusion when a dual keyword+semantic candidate falls below the semantic threshold", () => {
    const keyword = items([1, 2], "keyword");
    const semantic = items([3, 2, 4], "semantic");

    const atBase = recalculateHybridResults({
      query: "alpha beta",
      keywordResults: keyword,
      semanticResults: semantic,
      threshold: 0.25,
      rrfK: 60,
      limit: 5,
    });
    // B has keyword rank 2 + semantic rank 2 and outranks the single-list items.
    expect(atBase.map((item) => item.observationId)).toEqual([2, 1, 3, 4]);
    expect(atBase[0].matches?.keyword?.rank).toBe(2);
    expect(atBase[0].matches?.semantic?.rank).toBe(2);
    expect(atBase[0].score).toBeCloseTo(2 / 62, 12);

    const atHigher = recalculateHybridResults({
      query: "alpha beta",
      keywordResults: keyword,
      semanticResults: semantic,
      threshold: 0.5,
      rrfK: 60,
      limit: 5,
    });
    // B remains a valid keyword candidate (keyword rank 2), but loses its
    // semantic contribution and semantic match; D is dropped completely.
    expect(atHigher.map((item) => item.observationId)).toEqual([1, 3, 2]);
    const shared = atHigher.find((item) => item.observationId === 2)!;
    expect(shared.matches?.keyword?.rank).toBe(2);
    expect(shared.matches?.semantic).toBeUndefined();
    expect(shared.score).toBeCloseTo(1 / 62, 12);
    expect(shared.rank).toBe(3);
    expect(atHigher.some((item) => item.observationId === 4)).toBe(false);
  });

  it("computes metrics from recalculated results rather than filtered fused output", () => {
    const keyword = items([1, 2], "keyword");
    const semantic = items([3, 2, 4], "semantic");
    const query = {
      id: "cal-synthetic",
      split: "calibration" as const,
      category: "synthetic",
      query: "alpha beta",
      scope: "project" as const,
      relevant: ["alpha beta shared match"],
    };
    const baseResults = recalculateResultsForThreshold({
      query: query.query,
      keywordResults: keyword,
      semanticResults: semantic,
      mode: "hybrid",
      threshold: 0.25,
    });
    const higherResults = recalculateResultsForThreshold({
      query: query.query,
      keywordResults: keyword,
      semanticResults: semantic,
      mode: "hybrid",
      threshold: 0.5,
    });
    const baseMetrics = computeMetrics([{ query, results: baseResults }]);
    const higherMetrics = computeMetrics([{ query, results: higherResults }]);
    expect(baseMetrics.mrr).toBeCloseTo(1, 12);
    expect(higherMetrics.mrr).toBeCloseTo(1 / 3, 12);
    expect(higherMetrics.recallAt5).toBeCloseTo(1, 12);
    expect(higherMetrics.precisionAt1).toBe(0);
    expect(baseMetrics.scopeViolations).toBe(0);
    expect(higherMetrics.scopeViolations).toBe(0);
  });

  it("leaves keyword results unchanged for every threshold", () => {
    const keyword = items([1, 2], "keyword");
    expect(
      recalculateResultsForThreshold({
        query: "alpha beta",
        keywordResults: keyword,
        semanticResults: [],
        mode: "keyword",
        threshold: 0.99,
      }),
    ).toEqual(keyword);
  });
});
