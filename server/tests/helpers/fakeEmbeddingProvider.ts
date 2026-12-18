import type { EmbeddingProvider } from "../../src/embeddings/provider";

const CONCEPT_SPACE_DIMENSIONS = 16;
export const FAKE_EMBEDDING_DIMENSIONS = 32;

// Deterministic multilingual concept lexicon used ONLY by the simulated
// embedding provider in tests and retrieval evaluation. It is not BGE-M3.
const CONCEPT_WORDS: string[][] = [
  // 0 database
  ["database", "databases", "db", "sql", "postgres", "postgresql", "rdbms", "relazionale", "relazionali", "strutturati", "schema", "tabelle", "table", "tables", "query", "queries", "dati"],
  // 1 cache
  ["cache", "redis", "caching", "velocizza", "veloci", "veloce", "temporanea", "temporaneo", "memorizzazione"],
  // 2 authentication
  ["auth", "authentication", "autenticazione", "autenticato", "token", "bearer", "credenziali", "credentials", "sicurezza", "security", "password", "protette", "protetto", "protected", "accesso"],
  // 3 deployment
  ["deploy", "deployment", "rilasciare", "rilascio", "release", "pubblicato", "pubblicare", "pubblicazione", "cloudflare", "workers", "worker", "serverless", "produzione", "procedura", "processo", "procedure", "process"],
  // 4 frontend
  ["react", "frontend", "interfaccia", "ui", "browser", "componente", "componenti"],
  // 5 location
  ["vive", "vivo", "abita", "abitare", "milano", "city", "citta", "live", "lives", "living", "residente"],
  // 6 preference
  ["preferisce", "preferenza", "preferenze", "prefers", "preference", "prefer", "piace", "piacciono"],
  // 7 concise
  ["brevi", "breve", "concise", "short", "conciso", "risposte", "answers", "sintetiche"],
  // 8 work
  ["lavora", "lavoro", "developer", "sviluppatore", "backend", "ruolo", "impiegato", "engineer", "engineering", "team", "colleghi", "azienda"],
  // 9 coffee
  ["caffe", "coffee", "mattina", "morning", "colazione"],
  // 10 family
  ["famiglia", "family", "moglie", "wife", "figli", "children"],
  // 11 testing
  ["vitest", "test", "testing", "fixture", "fixtures", "pipeline"],
  // 12 vector search
  ["vettoriale", "vettoriali", "vector", "vectors", "embedding", "embeddings", "semantica", "semantico", "semantic", "ricerca", "search", "similarita", "cosine"],
  // 13 model / embeddings model
  ["bge", "m3", "dimensioni", "dimension", "dimensions", "1024", "modello", "model"],
  // 14 market script
  ["pump", "fun", "meter", "mercato", "market", "raccoglie", "script"],
  // 15 memory / knowledge graph
  ["memoria", "memory", "ricordi", "ricordare", "memorie", "knowledge", "graph", "grafo"],
];

const TOKEN_TO_CONCEPTS = new Map<string, number[]>();
CONCEPT_WORDS.forEach((words, concept) => {
  for (const word of words) {
    const list = TOKEN_TO_CONCEPTS.get(word) ?? [];
    list.push(concept);
    TOKEN_TO_CONCEPTS.set(word, list);
  }
});

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function hashToken(token: string): number {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function fakeEmbedText(text: string): number[] {
  const vector = new Array<number>(FAKE_EMBEDDING_DIMENSIONS).fill(0);
  const tokens = normalizeText(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const token of tokens) {
    const concepts = TOKEN_TO_CONCEPTS.get(token);
    if (concepts) {
      for (const concept of concepts) vector[concept] += 1;
    } else if (token.length > 2) {
      const bucket = CONCEPT_SPACE_DIMENSIONS + (hashToken(token) % (FAKE_EMBEDDING_DIMENSIONS - CONCEPT_SPACE_DIMENSIONS));
      vector[bucket] += 0.05;
    }
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

/**
 * Deterministic simulated EmbeddingProvider for unit/integration/evaluation
 * tests. It models synonyms and cross-language concepts without calling the
 * real Workers AI BGE-M3 model. Results must not be presented as real model quality.
 */
export class FakeEmbeddingProvider implements EmbeddingProvider {
  model: string;
  dimensions: number;
  embedCalls = 0;
  queryCalls = 0;
  textsEmbedded = 0;
  failEmbed = false;
  delayMs = 0;
  onEmbed?: () => void | Promise<void>;

  constructor(options: { model?: string; dimensions?: number } = {}) {
    this.model = options.model ?? "fake-concepts-v1";
    this.dimensions = options.dimensions ?? FAKE_EMBEDDING_DIMENSIONS;
  }

  async embed(texts: string[]): Promise<number[][]> {
    this.embedCalls++;
    this.textsEmbedded += texts.length;
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.onEmbed) await this.onEmbed();
    if (this.failEmbed) throw new Error("Simulated embedding service unavailable");
    return texts.map((text) => {
      const vector = fakeEmbedText(text);
      if (vector.length !== this.dimensions) throw new Error("Fake provider dimension mismatch");
      return vector;
    });
  }

  async embedQuery(text: string): Promise<number[]> {
    this.queryCalls++;
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.failEmbed) throw new Error("Simulated embedding service unavailable");
    return fakeEmbedText(text);
  }
}
