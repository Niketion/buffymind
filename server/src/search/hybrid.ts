import type { EmbeddingProvider } from "../embeddings/provider";
import {
  extractSignificantKeywordTerms,
  keywordSearch,
  keywordTermMatchesText,
  type KeywordQueryTerm,
} from "./keyword";
import { reciprocalRankFusion } from "./ranking";
import { semanticSearch, SemanticSearchUnavailableError } from "./semantic";
import type {
  SearchInput,
  SearchResponse,
  SearchResultItem,
  VectorIndex,
} from "./types";

export interface SearchDependencies {
  db: D1Database;
  semanticEnabled: boolean;
  embeddingProvider: EmbeddingProvider | null;
  vectorIndex: VectorIndex | null;
  minScore: number;
  vectorizeTimeoutMs: number;
  rrfK: number;
  schemaVersion?: string;
}

function gateKeywordResultsForHybrid(
  results: SearchResultItem[],
  query: string,
): SearchResultItem[] {
  const terms = extractSignificantKeywordTerms(query);
  // Single-token queries and exact identifiers keep their native keyword behavior.
  if (terms.length < 2) return results;
  return results.filter((item) => {
    const text = `${item.entityName} ${item.content}`;
    const matched = terms.filter((term: KeywordQueryTerm) => keywordTermMatchesText(term, text));
    if (matched.length >= 2) return true;
    return matched.some((term) => term.isIdentifier);
  });
}

function response(
  input: SearchInput,
  fields: Pick<SearchResponse, "usedMode" | "fallback" | "fallbackReason" | "results">,
): SearchResponse {
  return {
    query: input.query,
    ...(input.scope ? { scope: input.scope } : {}),
    requestedMode: input.mode,
    ...fields,
  };
}

export async function searchMemory(
  dependencies: SearchDependencies,
  input: SearchInput,
): Promise<SearchResponse> {
  const query = input.query.trim();
  const normalizedInput: SearchInput = { ...input, query };
  const semanticReady = Boolean(
    dependencies.semanticEnabled && dependencies.embeddingProvider && dependencies.vectorIndex,
  );

  if (normalizedInput.mode === "keyword") {
    const results = await keywordSearch(dependencies.db, {
      query,
      scope: normalizedInput.scope,
      limit: normalizedInput.limit,
    });
    return response(normalizedInput, { usedMode: "keyword", fallback: false, results });
  }

  if (normalizedInput.mode === "semantic") {
    if (!semanticReady) {
      throw new SemanticSearchUnavailableError("Semantic search is disabled or not configured");
    }
    const results = await semanticSearch(
      {
        db: dependencies.db,
        embeddingProvider: dependencies.embeddingProvider,
        vectorIndex: dependencies.vectorIndex,
        minScore: dependencies.minScore,
        vectorizeTimeoutMs: dependencies.vectorizeTimeoutMs,
        ...(dependencies.schemaVersion ? { schemaVersion: dependencies.schemaVersion } : {}),
      },
      { query, scope: normalizedInput.scope, limit: normalizedInput.limit },
    );
    return response(normalizedInput, { usedMode: "semantic", fallback: false, results });
  }

  const keywordPromise = keywordSearch(dependencies.db, {
    query,
    scope: normalizedInput.scope,
    limit: normalizedInput.limit,
  });
  const semanticPromise = semanticReady
    ? semanticSearch(
        {
          db: dependencies.db,
          embeddingProvider: dependencies.embeddingProvider,
          vectorIndex: dependencies.vectorIndex,
          minScore: dependencies.minScore,
          vectorizeTimeoutMs: dependencies.vectorizeTimeoutMs,
          ...(dependencies.schemaVersion ? { schemaVersion: dependencies.schemaVersion } : {}),
        },
        { query, scope: normalizedInput.scope, limit: normalizedInput.limit },
      )
    : Promise.resolve(null);

  const [keywordOutcome, semanticOutcome] = await Promise.allSettled([keywordPromise, semanticPromise]);
  if (keywordOutcome.status === "rejected") throw keywordOutcome.reason;
  const keywordResults: SearchResultItem[] = keywordOutcome.value;

  let semanticResults: SearchResultItem[] | null = null;
  if (!semanticReady) {
    return response(normalizedInput, {
      usedMode: "keyword",
      fallback: true,
      fallbackReason: dependencies.semanticEnabled ? "semantic_unavailable" : "semantic_disabled",
      results: keywordResults,
    });
  }
  if (semanticOutcome.status === "fulfilled" && semanticOutcome.value) {
    semanticResults = semanticOutcome.value;
  } else {
    return response(normalizedInput, {
      usedMode: "keyword",
      fallback: true,
      fallbackReason: "semantic_unavailable",
      results: keywordResults,
    });
  }

  // Hybrid fusion requires a stricter keyword match for multi-token queries.
  // A single common term in OR must not leak false positives when semantic
  // search returned nothing, nor outrank a strong semantic result.
  const gatedKeywordResults = gateKeywordResultsForHybrid(keywordResults, query);
  const fused = reciprocalRankFusion(
    {
      keyword: gatedKeywordResults.map((item) => ({ rank: item.rank, item, score: item.score })),
      semantic: semanticResults.map((item) => ({ rank: item.rank, item, score: item.score })),
    },
    {
      key: (item) => item.observationId,
      k: dependencies.rrfK,
      limit: normalizedInput.limit,
    },
  );

  const results: SearchResultItem[] = fused.map((entry, index) => ({
    observationId: entry.item.observationId,
    content: entry.item.content,
    entityName: entry.item.entityName,
    entityType: entry.item.entityType,
    scope: entry.item.scope,
    rank: index + 1,
    score: entry.score,
    retrieval: "hybrid",
    matches: {
      ...(entry.keyword ? { keyword: entry.keyword } : {}),
      ...(entry.semantic ? { semantic: entry.semantic } : {}),
    },
  }));

  return response(normalizedInput, {
    usedMode: "hybrid",
    fallback: false,
    results,
  });
}
