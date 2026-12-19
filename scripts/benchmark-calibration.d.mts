export interface CalibrationItem {
  observationId: number;
  content: string;
  entityName: string;
  entityType: string;
  scope: string;
  rank: number;
  score: number;
  retrieval?: string;
  matches?: {
    keyword?: { rank: number; score: number };
    semantic?: { rank: number; score: number };
  };
}

export function extractSignificantKeywordTerms(query: string): unknown[];
export function gateKeywordResultsForHybrid<T extends CalibrationItem>(results: T[], query: string): T[];
export function applySemanticThreshold<T extends CalibrationItem>(results: T[], threshold: number): T[];
export function recalculateHybridResults(args: {
  query: string;
  keywordResults: CalibrationItem[];
  semanticResults: CalibrationItem[];
  threshold: number;
  rrfK?: number;
  limit?: number;
}): CalibrationItem[];
export function recalculateResultsForThreshold(args: {
  query: string;
  keywordResults: CalibrationItem[];
  semanticResults: CalibrationItem[];
  mode: "keyword" | "semantic" | "hybrid";
  threshold: number;
  rrfK?: number;
  limit?: number;
}): CalibrationItem[];
