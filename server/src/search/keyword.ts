import type { Scope } from "../db";
import { queryKeywordIndex } from "./repository";
import type { SearchResultItem } from "./types";

const TOKEN_PATTERN = /[\p{L}\p{N}]+(?:[._\-/][\p{L}\p{N}]+)*/gu;

// Small bilingual stopword list for natural-language queries. Technical terms
// (for example "AI", "D1", "bge-m3") are kept.
const STOPWORDS = new Set([
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una",
  "di", "del", "dello", "della", "dei", "degli", "delle",
  "al", "allo", "alla", "agli", "alle", "dal", "dallo", "dalla", "dai", "dagli", "dalle",
  "nel", "nello", "nella", "nei", "negli", "nelle", "sul", "sullo", "sulla", "sui", "sugli", "sulle",
  "con", "per", "tra", "fra", "che", "cosa", "come", "qual", "quale", "quali", "dove", "quando", "chi",
  "non", "sono", "sei", "siamo", "siete", "essere", "stato", "stata", "stati", "state",
  "ha", "hanno", "ho", "hai", "abbiamo", "avete", "mi", "ti", "si", "ci", "vi", "loro",
  "piu", "anche", "ma", "pero", "se", "questo", "questa", "questi", "queste", "quello", "quella",
  "the", "an", "and", "or", "of", "to", "in", "on", "at", "by", "from", "as", "for", "with",
  "is", "are", "was", "were", "be", "been", "being", "it", "its", "this", "that", "these", "those",
  "you", "your", "we", "our", "they", "their", "he", "she", "his", "her",
  "what", "which", "who", "how", "when", "where", "why", "do", "does", "did", "can", "could",
  "should", "would", "have", "has", "had", "not", "no", "about", "into", "over", "under",
  "tell", "show", "find",
]);

export interface KeywordQueryTerm {
  text: string;
  normalized: string;
  subtokens: string[];
  isIdentifier: boolean;
}

export function extractKeywordTerms(query: string): string[] {
  return query.match(TOKEN_PATTERN) ?? [];
}

function normalizeKeywordText(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function tokenizeForMatch(value: string): string[] {
  return normalizeKeywordText(value).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function isIdentifierTerm(term: string): boolean {
  return /[._\-/]|\d|[a-z][A-Z]|^[A-Z]{2,}$/.test(term);
}

/**
 * Returns the deduplicated significant query terms used by hybrid gating.
 * Matching mirrors the FTS5 unicode61 tokenizer (case and diacritics folded,
 * punctuation and separators split into phrase tokens).
 */
export function extractSignificantKeywordTerms(query: string): KeywordQueryTerm[] {
  const selected = extractKeywordTerms(query).filter((term) => {
    const lower = term.toLowerCase();
    return lower.length > 1 && !STOPWORDS.has(lower);
  });
  const seen = new Set<string>();
  const terms: KeywordQueryTerm[] = [];
  for (const term of selected) {
    const normalized = normalizeKeywordText(term);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const subtokens = tokenizeForMatch(term);
    if (subtokens.length === 0) continue;
    terms.push({ text: term, normalized, subtokens, isIdentifier: isIdentifierTerm(term) });
  }
  return terms;
}

export function keywordTermMatchesText(term: KeywordQueryTerm, text: string): boolean {
  const candidateTokens = new Set(tokenizeForMatch(text));
  return term.subtokens.every((token) => candidateTokens.has(token));
}

/**
 * Converts a natural-language query into a safe FTS5 MATCH expression.
 * Every term is quoted and joined with OR. FTS5 syntax characters from user
 * input are therefore treated as literal tokens, not operators.
 */
export function buildFtsMatchQuery(query: string): string | null {
  const terms = extractKeywordTerms(query);
  const selected = terms.filter((term) => {
    const lower = term.toLowerCase();
    return lower.length > 1 && !STOPWORDS.has(lower);
  });
  if (selected.length === 0) return null;
  const unique = [...new Set(selected)];
  return unique.map((term) => `"${term.replace(/"/g, '""')}"`).join(" OR ");
}

export async function keywordSearch(
  db: D1Database,
  input: { query: string; scope?: Scope; limit: number },
): Promise<SearchResultItem[]> {
  const matchExpression = buildFtsMatchQuery(input.query);
  if (!matchExpression) return [];
  const rows = await queryKeywordIndex(db, matchExpression, input.scope, input.limit);
  return rows.map((row, index) => ({
    observationId: row.id,
    content: row.content,
    entityName: row.entity_name,
    entityType: row.entity_type,
    scope: row.scope,
    rank: index + 1,
    // FTS5 bm25() returns lower (more negative) values for better matches.
    // The inverted value is a relevance score, not a probability.
    score: -row.bm25_score,
    retrieval: "keyword" as const,
  }));
}
