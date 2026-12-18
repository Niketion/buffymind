import type { Scope } from "../db";

export const SEARCH_MODES = ["keyword", "semantic", "hybrid"] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];

export type RetrievalMethod = "keyword" | "semantic" | "hybrid";

export interface SearchInput {
  query: string;
  scope?: Scope;
  mode: SearchMode;
  limit: number;
}

export interface ObservationRecord {
  observationId: number;
  content: string;
  entityName: string;
  entityType: string;
  scope: Scope;
}

export interface SearchResultItem extends ObservationRecord {
  rank: number;
  score: number;
  retrieval: RetrievalMethod;
  matches?: {
    keyword?: { rank: number; score: number };
    semantic?: { rank: number; score: number };
  };
}

export interface SearchResponse {
  query: string;
  scope?: Scope;
  requestedMode: SearchMode;
  usedMode: RetrievalMethod;
  fallback: boolean;
  fallbackReason?: string;
  results: SearchResultItem[];
}

export interface VectorQueryOptions {
  topK: number;
  namespace?: string;
  returnMetadata?: "none" | "indexed" | "all";
}

export interface VectorMatch {
  id: string;
  score: number;
  metadata?: Record<string, unknown>;
}

export interface VectorUpsertVector {
  id: string;
  values: number[];
  namespace?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface VectorIndex {
  query(vector: number[], options: VectorQueryOptions): Promise<{ matches: VectorMatch[] }>;
  upsert(vectors: VectorUpsertVector[]): Promise<unknown>;
  deleteByIds(ids: string[]): Promise<unknown>;
  /** Optional physical state inspection used by tombstone reconciliation. */
  getByIds?(ids: string[]): Promise<VectorMatch[]>;
}

export function observationVectorId(observationId: number): string {
  return `obs-${observationId}`;
}

export interface VectorMetadata {
  observationId: number;
  scope: Scope;
  model: string;
  contentHash: string;
}
