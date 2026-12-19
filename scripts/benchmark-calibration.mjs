// Pure recalculation helpers for the opt-in staging benchmark.
// They mirror the server's keyword gating and RRF contract so candidate
// thresholds are applied to semantic candidates BEFORE fusion, preserving
// valid keyword candidates and recomputing ranking and scores.

const TOKEN_PATTERN = /[\p{L}\p{N}]+(?:[._\-/][\p{L}\p{N}]+)*/gu;

// Mirrors server/src/search/keyword.ts.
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

function normalizeKeywordText(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function tokenizeForMatch(value) {
  return normalizeKeywordText(value).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function isIdentifierTerm(term) {
  return /[._\-/]|\d|[a-z][A-Z]|^[A-Z]{2,}$/.test(term);
}

export function extractSignificantKeywordTerms(query) {
  const selected = (query.match(TOKEN_PATTERN) ?? []).filter((term) => {
    const lower = term.toLowerCase();
    return lower.length > 1 && !STOPWORDS.has(lower);
  });
  const seen = new Set();
  const terms = [];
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

export function keywordTermMatchesText(term, text) {
  const candidateTokens = new Set(tokenizeForMatch(text));
  return term.subtokens.every((token) => candidateTokens.has(token));
}

export function gateKeywordResultsForHybrid(results, query) {
  const terms = extractSignificantKeywordTerms(query);
  if (terms.length < 2) return results;
  return results.filter((item) => {
    const text = `${item.entityName} ${item.content}`;
    const matched = terms.filter((term) => keywordTermMatchesText(term, text));
    if (matched.length >= 2) return true;
    return matched.some((term) => term.isIdentifier);
  });
}

/**
 * Semantic candidates are filtered and compactly re-ranked before fusion,
 * exactly as semanticSearch() does when minScore changes on the server.
 */
export function applySemanticThreshold(results, threshold) {
  return results
    .filter((item) => Number.isFinite(Number(item.score)) && Number(item.score) >= threshold)
    .sort(
      (a, b) =>
        Number(b.score) - Number(a.score) ||
        Number(a.observationId) - Number(b.observationId),
    )
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

/**
 * Reciprocal Rank Fusion over valid keyword candidates and threshold-filtered
 * semantic candidates. Tie-breaking matches server/src/search/ranking.ts.
 */
export function recalculateHybridResults({
  query,
  keywordResults,
  semanticResults,
  threshold,
  rrfK = 60,
  limit = 5,
}) {
  const keyword = gateKeywordResultsForHybrid(keywordResults, query);
  const semantic = applySemanticThreshold(semanticResults, threshold);
  const fused = new Map();

  const addList = (name, entries) => {
    for (const entry of entries) {
      const rank = Number(entry.rank);
      if (!Number.isFinite(rank) || rank < 1) continue;
      const key = entry.observationId;
      let current = fused.get(key);
      if (!current) {
        current = { item: entry, score: 0 };
        fused.set(key, current);
      }
      const existing = current[name];
      if (existing && existing.rank <= rank) continue;
      if (existing) current.score -= 1 / (rrfK + existing.rank);
      current[name] = { rank, score: entry.score };
      current.score += 1 / (rrfK + rank);
    }
  };

  addList("keyword", keyword);
  addList("semantic", semantic);

  return [...fused.entries()]
    .sort(([keyA, a], [keyB, b]) => {
      if (b.score !== a.score) return b.score - a.score;
      const ak = a.keyword?.rank ?? Number.POSITIVE_INFINITY;
      const bk = b.keyword?.rank ?? Number.POSITIVE_INFINITY;
      if (ak !== bk) return ak - bk;
      const as = a.semantic?.rank ?? Number.POSITIVE_INFINITY;
      const bs = b.semantic?.rank ?? Number.POSITIVE_INFINITY;
      if (as !== bs) return as - bs;
      return String(keyA).localeCompare(String(keyB));
    })
    .slice(0, limit)
    .map(([, entry], index) => ({
      ...entry.item,
      rank: index + 1,
      score: entry.score,
      retrieval: "hybrid",
      matches: {
        ...(entry.keyword ? { keyword: entry.keyword } : {}),
        ...(entry.semantic ? { semantic: entry.semantic } : {}),
      },
    }));
}

export function recalculateResultsForThreshold({
  query,
  keywordResults,
  semanticResults,
  mode,
  threshold,
  rrfK = 60,
  limit = 5,
}) {
  if (mode === "keyword") return keywordResults.slice(0, limit);
  if (mode === "semantic") return applySemanticThreshold(semanticResults, threshold).slice(0, limit);
  return recalculateHybridResults({ query, keywordResults, semanticResults, threshold, rrfK, limit });
}
