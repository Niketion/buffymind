import type {
  VectorIndex,
  VectorMatch,
  VectorQueryOptions,
  VectorUpsertVector,
} from "../../src/search/types";

interface StoredVector {
  values: number[];
  metadata?: Record<string, string | number | boolean>;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error("Vector length mismatch");
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * In-memory Vectorize simulator with namespaces, cosine similarity and
 * injectable failures/delays. Used only in tests; it is not a Cloudflare service.
 */
export class FakeVectorIndex implements VectorIndex {
  readonly namespaces = new Map<string, Map<string, StoredVector>>();
  upsertCalls = 0;
  queryCalls = 0;
  deleteCalls = 0;
  upsertedVectors = 0;
  deletedIds: string[] = [];
  failUpsert = false;
  failQuery = false;
  failDelete = false;
  queryDelayMs = 0;
  onUpsert?: () => void | Promise<void>;

  async upsert(vectors: VectorUpsertVector[]): Promise<void> {
    this.upsertCalls++;
    if (this.failUpsert) throw new Error("Vectorize upsert unavailable");
    if (this.onUpsert) await this.onUpsert();
    for (const vector of vectors) {
      const namespace = vector.namespace ?? "";
      let map = this.namespaces.get(namespace);
      if (!map) {
        map = new Map();
        this.namespaces.set(namespace, map);
      }
      map.set(vector.id, {
        values: [...vector.values],
        ...(vector.metadata ? { metadata: { ...vector.metadata } } : {}),
      });
      this.upsertedVectors++;
    }
  }

  async query(vector: number[], options: VectorQueryOptions): Promise<{ matches: VectorMatch[] }> {
    this.queryCalls++;
    if (this.queryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.queryDelayMs));
    }
    if (this.failQuery) throw new Error("Vectorize query unavailable");
    const namespace = options.namespace ?? "";
    const map = this.namespaces.get(namespace) ?? new Map<string, StoredVector>();
    const matches: VectorMatch[] = [...map.entries()]
      .map(([id, stored]) => ({
        id,
        score: cosineSimilarity(vector, stored.values),
        ...(stored.metadata ? { metadata: { ...stored.metadata } } : {}),
      }))
      .filter((match) => Number.isFinite(match.score))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, options.topK);
    return { matches };
  }

  async deleteByIds(ids: string[]): Promise<void> {
    this.deleteCalls++;
    if (this.failDelete) throw new Error("Vectorize delete unavailable");
    this.deletedIds.push(...ids);
    for (const map of this.namespaces.values()) {
      for (const id of ids) map.delete(id);
    }
  }

  async getByIds(ids: string[]): Promise<VectorMatch[]> {
    const found: VectorMatch[] = [];
    for (const map of this.namespaces.values()) {
      for (const id of ids) {
        const stored = map.get(id);
        if (!stored) continue;
        found.push({
          id,
          score: 1,
          ...(stored.metadata ? { metadata: { ...stored.metadata } } : {}),
        });
      }
    }
    return found;
  }

  countVectors(): number {
    let total = 0;
    for (const map of this.namespaces.values()) total += map.size;
    return total;
  }

  idsInNamespace(namespace: string): string[] {
    return [...(this.namespaces.get(namespace)?.keys() ?? [])];
  }
}
