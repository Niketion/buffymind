import type { VectorIndex } from "./types";

/**
 * Adapts the Cloudflare Vectorize Workers binding to the narrow VectorIndex
 * interface used by the search and indexing modules (and by test fakes).
 */
export function createCloudflareVectorIndex(index: VectorizeIndex): VectorIndex {
  return {
    async query(vector, options) {
      const result = await index.query(vector, {
        topK: options.topK,
        namespace: options.namespace,
        returnMetadata: options.returnMetadata ?? "all",
        returnValues: false,
      });
      return {
        matches: (result.matches ?? []).map((match) => ({
          id: match.id,
          score: Number(match.score),
          metadata: match.metadata as Record<string, unknown> | undefined,
        })),
      };
    },
    async upsert(vectors) {
      await index.upsert(
        vectors.map((vector) => ({
          id: vector.id,
          values: vector.values,
          namespace: vector.namespace,
          metadata: vector.metadata,
        })),
      );
    },
    async deleteByIds(ids) {
      await index.deleteByIds(ids);
    },
    async getByIds(ids) {
      const vectors = await index.getByIds(ids);
      return (vectors ?? []).map((vector) => ({
        id: vector.id,
        score: 1,
        metadata: vector.metadata as Record<string, unknown> | undefined,
      }));
    },
  };
}
