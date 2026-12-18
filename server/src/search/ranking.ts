export const DEFAULT_RRF_K = 60;

export interface RankedEntry<T> {
  rank: number;
  item: T;
  score: number;
}

export interface FusedEntry<T> {
  item: T;
  score: number;
  keyword?: { rank: number; score: number };
  semantic?: { rank: number; score: number };
}

export interface ReciprocalRankFusionOptions<T> {
  key: (item: T) => string | number;
  k?: number;
  limit?: number;
}

/**
 * Reciprocal Rank Fusion: score = sum(1 / (k + rank)) across the input lists.
 * Ranks start at 1. The constant k=60 is the standard value from Cormack et al.
 * Duplicate items keep the best rank from each list and are merged into one entry.
 */
export function reciprocalRankFusion<T>(
  lists: { keyword?: RankedEntry<T>[]; semantic?: RankedEntry<T>[] },
  options: ReciprocalRankFusionOptions<T>,
): FusedEntry<T>[] {
  const k = options.k ?? DEFAULT_RRF_K;
  if (!Number.isFinite(k) || k < 0) throw new Error("RRF k must be a non-negative finite number");

  const fused = new Map<string | number, FusedEntry<T>>();

  const addList = (name: "keyword" | "semantic", entries?: RankedEntry<T>[]) => {
    if (!entries) return;
    for (const entry of entries) {
      if (!Number.isFinite(entry.rank) || entry.rank < 1) continue;
      const key = options.key(entry.item);
      let current = fused.get(key);
      if (!current) {
        current = { item: entry.item, score: 0 };
        fused.set(key, current);
      }
      const existing = current[name];
      if (existing && existing.rank <= entry.rank) continue;
      if (existing) current.score -= 1 / (k + existing.rank);
      current[name] = { rank: entry.rank, score: entry.score };
      current.score += 1 / (k + entry.rank);
    }
  };

  addList("keyword", lists.keyword);
  addList("semantic", lists.semantic);

  const sorted = [...fused.entries()].sort(([keyA, a], [keyB, b]) => {
    if (b.score !== a.score) return b.score - a.score;
    const ak = a.keyword?.rank ?? Number.POSITIVE_INFINITY;
    const bk = b.keyword?.rank ?? Number.POSITIVE_INFINITY;
    if (ak !== bk) return ak - bk;
    const as = a.semantic?.rank ?? Number.POSITIVE_INFINITY;
    const bs = b.semantic?.rank ?? Number.POSITIVE_INFINITY;
    if (as !== bs) return as - bs;
    return String(keyA).localeCompare(String(keyB));
  });

  const entries = sorted.map(([, entry]) => entry);
  return options.limit !== undefined ? entries.slice(0, options.limit) : entries;
}
