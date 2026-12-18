export interface BenchmarkQuery {
  id: string;
  split: "calibration" | "evaluation";
  category: string;
  query: string;
  scope?: "personal" | "professional" | "project";
  relevant: string[];
}

export interface BenchmarkObservation {
  scope: "personal" | "professional" | "project";
  entityName: string;
  entityType: string;
  content: string;
}

export interface BenchmarkResultItem {
  content: string;
  scope: string;
}

export interface RetrievalMetrics {
  /** Precision@k = mean over answerable queries of (relevant items in top k) / k. Denominator: answerable queries. */
  precisionAt1: number;
  precisionAt3: number;
  precisionAt5: number;
  /** Recall@k = mean over answerable queries of (relevant items in top k) / |relevant|. Denominator: answerable queries. */
  recallAt1: number;
  recallAt3: number;
  recallAt5: number;
  /** Mean Reciprocal Rank of the first relevant item. Denominator: answerable queries. */
  mrr: number;
  /** Mean NDCG@5 with binary relevance, ideal ranking has min(|relevant|, 5) relevant items. Denominator: answerable queries. */
  ndcgAt5: number;
  /** Negative queries with at least one returned result divided by total negative queries (no relevant answers). */
  falsePositiveRate: number;
  /** Result items whose scope differs from the requested scope across all queries. */
  scopeViolations: number;
  answerableQueries: number;
  negativeQueries: number;
}

function dcgAt5(relevantFlags: boolean[]): number {
  let sum = 0;
  for (let index = 0; index < Math.min(5, relevantFlags.length); index++) {
    if (relevantFlags[index]) sum += 1 / Math.log2(index + 2);
  }
  return sum;
}

export function computeMetrics(
  responses: { query: BenchmarkQuery; results: BenchmarkResultItem[] }[],
): RetrievalMetrics {
  let p1 = 0;
  let p3 = 0;
  let p5 = 0;
  let r1 = 0;
  let r3 = 0;
  let r5 = 0;
  let mrr = 0;
  let ndcg = 0;
  let answerable = 0;
  let negativeTotal = 0;
  let negativeWithResults = 0;
  let scopeViolations = 0;

  for (const { query, results } of responses) {
    if (query.scope) {
      scopeViolations += results.filter((item) => item.scope !== query.scope).length;
    }
    if (query.relevant.length === 0) {
      negativeTotal++;
      if (results.length > 0) negativeWithResults++;
      continue;
    }
    answerable++;
    const relevant = new Set(query.relevant);
    const top5 = results.slice(0, 5);
    const flags = top5.map((item) => relevant.has(item.content));
    const hits1 = flags.slice(0, 1).filter(Boolean).length;
    const hits3 = flags.slice(0, 3).filter(Boolean).length;
    const hits5 = flags.filter(Boolean).length;
    p1 += hits1 / 1;
    p3 += hits3 / 3;
    p5 += hits5 / 5;
    r1 += hits1 / relevant.size;
    r3 += hits3 / relevant.size;
    r5 += hits5 / relevant.size;
    const firstIndex = flags.findIndex(Boolean);
    mrr += firstIndex >= 0 ? 1 / (firstIndex + 1) : 0;
    const idealFlags = Array.from({ length: Math.min(relevant.size, 5) }, () => true);
    const ideal = dcgAt5(idealFlags);
    ndcg += ideal > 0 ? dcgAt5(flags) / ideal : 0;
  }

  const safe = (value: number, denominator: number) => (denominator > 0 ? value / denominator : 0);
  return {
    precisionAt1: safe(p1, answerable),
    precisionAt3: safe(p3, answerable),
    precisionAt5: safe(p5, answerable),
    recallAt1: safe(r1, answerable),
    recallAt3: safe(r3, answerable),
    recallAt5: safe(r5, answerable),
    mrr: safe(mrr, answerable),
    ndcgAt5: safe(ndcg, answerable),
    falsePositiveRate: safe(negativeWithResults, negativeTotal),
    scopeViolations,
    answerableQueries: answerable,
    negativeQueries: negativeTotal,
  };
}
