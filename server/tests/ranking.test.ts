import { describe, expect, it } from "vitest";
import { reciprocalRankFusion } from "../src/search/ranking";

describe("reciprocal rank fusion", () => {
  it("fuses two ranked lists with 1/(k + rank) and deduplicates", () => {
    const fused = reciprocalRankFusion(
      {
        keyword: [
          { rank: 1, item: "A", score: 9 },
          { rank: 2, item: "B", score: 5 },
        ],
        semantic: [
          { rank: 1, item: "B", score: 0.9 },
          { rank: 2, item: "C", score: 0.8 },
        ],
      },
      { key: (item) => item, k: 60 },
    );

    expect(fused.map((entry) => entry.item)).toEqual(["B", "A", "C"]);
    expect(fused[0].score).toBeCloseTo(1 / 62 + 1 / 61, 12);
    expect(fused[0].keyword).toEqual({ rank: 2, score: 5 });
    expect(fused[0].semantic).toEqual({ rank: 1, score: 0.9 });
    expect(fused[1].score).toBeCloseTo(1 / 61, 12);
    expect(fused[2].score).toBeCloseTo(1 / 62, 12);
  });

  it("supports a single list, limits results and breaks ties deterministically", () => {
    const fused = reciprocalRankFusion(
      {
        keyword: [
          { rank: 1, item: "first", score: 1 },
          { rank: 2, item: "second", score: 1 },
        ],
      },
      { key: (item) => item, limit: 1 },
    );
    expect(fused).toHaveLength(1);
    expect(fused[0].item).toBe("first");

    const tied = reciprocalRankFusion(
      {
        keyword: [{ rank: 1, item: "b", score: 1 }],
        semantic: [{ rank: 1, item: "a", score: 1 }],
      },
      { key: (item) => item },
    );
    // On equal RRF score, the item present in the keyword list ranks first.
    expect(tied.map((entry) => entry.item)).toEqual(["b", "a"]);
    expect(tied[0].score).toBeCloseTo(tied[1].score, 12);
  });

  it("ignores invalid ranks and validates k", () => {
    const fused = reciprocalRankFusion(
      {
        keyword: [
          { rank: 0, item: "bad", score: 1 },
          { rank: 3, item: "good", score: 1 },
        ],
      },
      { key: (item) => item, k: 0 },
    );
    expect(fused).toHaveLength(1);
    expect(fused[0].item).toBe("good");
    expect(fused[0].score).toBeCloseTo(1 / 3, 12);

    expect(() =>
      reciprocalRankFusion(
        { keyword: [] as { rank: number; item: string; score: number }[] },
        { key: (item) => item, k: -1 },
      ),
    ).toThrow();
  });

  it("keeps the best rank when an item is duplicated inside one list", () => {
    const fused = reciprocalRankFusion(
      {
        keyword: [
          { rank: 1, item: "A", score: 10 },
          { rank: 4, item: "A", score: 2 },
        ],
      },
      { key: (item) => item },
    );
    expect(fused).toHaveLength(1);
    expect(fused[0].keyword).toEqual({ rank: 1, score: 10 });
    expect(fused[0].score).toBeCloseTo(1 / 61, 12);
  });
});
