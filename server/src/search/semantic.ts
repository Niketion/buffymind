import { SCOPES, type Scope } from "../db";
import {
  EMBEDDING_SCHEMA_VERSION,
  buildObservationEmbeddingText,
  embeddingHashInput,
  type EmbeddingProvider,
} from "../embeddings/provider";
import { safeErrorMessage, sha256Hex, withTimeout } from "../util";
import { fetchObservationsByIds } from "./repository";
import {
  observationVectorId,
  type SearchResultItem,
  type VectorIndex,
  type VectorMatch,
} from "./types";

export class SemanticSearchUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SemanticSearchUnavailableError";
  }
}

export interface SemanticSearchDependencies {
  db: D1Database;
  embeddingProvider: EmbeddingProvider | null;
  vectorIndex: VectorIndex | null;
  minScore: number;
  vectorizeTimeoutMs: number;
  schemaVersion?: string;
}

const MAX_TOP_K = 50;

function isScope(value: unknown): value is Scope {
  return typeof value === "string" && (SCOPES as readonly string[]).includes(value);
}

interface ValidatedMatch {
  observationId: number;
  scope: Scope;
  score: number;
  contentHash: string;
}

function validateMatch(match: VectorMatch, expectedScope: Scope, model: string): ValidatedMatch | null {
  if (!Number.isFinite(match.score)) return null;
  const metadata = match.metadata;
  if (!metadata) return null;
  const observationId = metadata.observationId;
  if (typeof observationId !== "number" || !Number.isInteger(observationId) || observationId <= 0) return null;
  if (match.id !== observationVectorId(observationId)) return null;
  if (!isScope(metadata.scope) || metadata.scope !== expectedScope) return null;
  if (metadata.model !== model) return null;
  if (typeof metadata.contentHash !== "string" || metadata.contentHash.length === 0) return null;
  return {
    observationId,
    scope: metadata.scope,
    score: match.score,
    contentHash: metadata.contentHash,
  };
}

export async function semanticSearch(
  dependencies: SemanticSearchDependencies,
  input: { query: string; scope?: Scope; limit: number },
): Promise<SearchResultItem[]> {
  const { db, embeddingProvider, vectorIndex, minScore, vectorizeTimeoutMs } = dependencies;
  if (!embeddingProvider || !vectorIndex) {
    throw new SemanticSearchUnavailableError("Semantic search is disabled or not configured");
  }
  const schemaVersion = dependencies.schemaVersion ?? EMBEDDING_SCHEMA_VERSION;

  let queryVector: number[];
  try {
    queryVector = await embeddingProvider.embedQuery(input.query);
  } catch (error) {
    throw new SemanticSearchUnavailableError(safeErrorMessage(error, "Query embedding failed"));
  }

  const namespaces: Scope[] = input.scope ? [input.scope] : [...SCOPES];
  // Candidate pool larger than the requested limit to absorb D1 verification
  // and scope filtering. topK with metadata is capped at 50 by Vectorize.
  const topK = Math.min(MAX_TOP_K, Math.max(input.limit * 4, 10));

  let matches: (VectorMatch & { namespace: Scope })[];
  try {
    const responses = await Promise.all(
      namespaces.map(async (namespace) => {
        const response = await withTimeout(
          vectorIndex.query(queryVector, { topK, namespace, returnMetadata: "all" }),
          vectorizeTimeoutMs,
          "Vectorize query",
        );
        return (response.matches ?? []).map((match) => ({ ...match, namespace }));
      }),
    );
    matches = responses.flat();
  } catch (error) {
    throw new SemanticSearchUnavailableError(safeErrorMessage(error, "Vector search failed"));
  }

  const bestByObservation = new Map<number, ValidatedMatch>();
  for (const match of matches) {
    if (match.score < minScore) continue;
    const validated = validateMatch(match, match.namespace, embeddingProvider.model);
    if (!validated) continue;
    if (input.scope && validated.scope !== input.scope) continue;
    const current = bestByObservation.get(validated.observationId);
    if (!current || validated.score > current.score) bestByObservation.set(validated.observationId, validated);
  }

  const candidates = [...bestByObservation.values()].sort(
    (a, b) => b.score - a.score || a.observationId - b.observationId,
  );
  if (candidates.length === 0) return [];

  // D1 is the source of truth: observations deleted from D1 are dropped even
  // if their vectors are still present in Vectorize (eventual consistency).
  const records = await fetchObservationsByIds(
    db,
    candidates.map((candidate) => candidate.observationId),
  );

  const results: SearchResultItem[] = [];
  for (const candidate of candidates) {
    const record = records.get(candidate.observationId);
    if (!record) continue;
    if (record.scope !== candidate.scope) continue;
    if (input.scope && record.scope !== input.scope) continue;

    // Reject vectors that no longer match the current observation, embedding
    // schema, model or dimensions. This fences stale in-flight upserts and
    // previous model generations even while Vectorize is eventually consistent.
    const state = record.vectorState;
    if (!state) continue;
    if (state.vectorId !== observationVectorId(candidate.observationId)) continue;
    if (state.model !== embeddingProvider.model) continue;
    if (state.dimensions !== embeddingProvider.dimensions) continue;
    if (state.schemaVersion !== schemaVersion) continue;
    const text = buildObservationEmbeddingText(record.entityName, record.entityType, record.content);
    const expectedHash = await sha256Hex(embeddingHashInput(text, schemaVersion));
    if (state.contentHash !== expectedHash) continue;
    if (candidate.contentHash !== expectedHash) continue;

    results.push({
      observationId: record.observationId,
      content: record.content,
      entityName: record.entityName,
      entityType: record.entityType,
      scope: record.scope,
      rank: results.length + 1,
      score: candidate.score,
      retrieval: "semantic",
    });
    if (results.length >= input.limit) break;
  }
  return results;
}
