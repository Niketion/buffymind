import type { Scope } from "../../src/db";

export interface EvalObservation {
  scope: Scope;
  entityName: string;
  entityType: string;
  content: string;
}

export interface EvalQuery {
  query: string;
  scope?: Scope;
  /** Exact observation contents expected as relevant. Empty means no relevant results. */
  relevant: string[];
}

/**
 * Synthetic multilingual retrieval dataset (Italian and English) used with the
 * simulated concept embedding provider. It covers exact matches, synonyms,
 * paraphrases, proper names, technical terms, no-answer queries and scope isolation.
 * It does not measure the quality of the real BGE-M3 model.
 */
export const EVAL_OBSERVATIONS: EvalObservation[] = [
  // Personal
  {
    scope: "personal",
    entityName: "Profilo utente",
    entityType: "person",
    content: "Preferisce risposte brevi.",
  },
  {
    scope: "personal",
    entityName: "Profilo utente",
    entityType: "person",
    content: "Vive a Milano.",
  },
  {
    scope: "personal",
    entityName: "Profilo utente",
    entityType: "person",
    content: "Beve caffè senza zucchero la mattina.",
  },
  {
    scope: "personal",
    entityName: "Famiglia",
    entityType: "person",
    content: "Ha una moglie e due figli.",
  },
  // Professional
  {
    scope: "professional",
    entityName: "Carriera",
    entityType: "role",
    content: "Lavora come backend developer con Python.",
  },
  {
    scope: "professional",
    entityName: "Team",
    entityType: "team",
    content: "Il team usa Redis per la cache delle query frequenti.",
  },
  {
    scope: "professional",
    entityName: "Competenze",
    entityType: "skill",
    content: "Conosce l'autenticazione con token Bearer e la sicurezza delle API.",
  },
  // Project
  {
    scope: "project",
    entityName: "BuffyMind",
    entityType: "project",
    content: "Il progetto usa PostgreSQL come database relazionale.",
  },
  {
    scope: "project",
    entityName: "BuffyMind",
    entityType: "project",
    content: "La ricerca semantica usa embedding vettoriali con Vectorize.",
  },
  {
    scope: "project",
    entityName: "BuffyMind",
    entityType: "project",
    content: "Il deploy avviene su Cloudflare Workers con D1.",
  },
  {
    scope: "project",
    entityName: "BuffyMind",
    entityType: "project",
    content: "Il modello bge-m3 genera embedding a 1024 dimensioni.",
  },
  {
    scope: "project",
    entityName: "BuffyMind",
    entityType: "project",
    content: "La pipeline di test usa Vitest con fixture sintetiche.",
  },
  {
    scope: "project",
    entityName: "pump.fun.meter",
    entityType: "tool",
    content: "Lo script pump.fun.meter raccoglie informazioni di mercato.",
  },
  {
    scope: "project",
    entityName: "BuffyMind",
    entityType: "project",
    content: "Le credenziali sono protette da token Bearer e autenticazione.",
  },
];

export const EVAL_QUERIES: EvalQuery[] = [
  { query: "PostgreSQL", scope: "project", relevant: ["Il progetto usa PostgreSQL come database relazionale."] },
  { query: "bge-m3", scope: "project", relevant: ["Il modello bge-m3 genera embedding a 1024 dimensioni."] },
  {
    query: "pump.fun.meter",
    scope: "project",
    relevant: ["Lo script pump.fun.meter raccoglie informazioni di mercato."],
  },
  {
    query: "D1",
    scope: "project",
    relevant: ["Il deploy avviene su Cloudflare Workers con D1."],
  },
  {
    query: "dove sono salvati i dati strutturati?",
    scope: "project",
    relevant: ["Il progetto usa PostgreSQL come database relazionale."],
  },
  {
    query: "short answers preference",
    scope: "personal",
    relevant: ["Preferisce risposte brevi."],
  },
  {
    query: "where does the user live?",
    scope: "personal",
    relevant: ["Vive a Milano."],
  },
  {
    query: "come viene pubblicato il servizio?",
    scope: "project",
    relevant: ["Il deploy avviene su Cloudflare Workers con D1."],
  },
  {
    query: "how is authentication protected?",
    scope: "project",
    relevant: ["Le credenziali sono protette da token Bearer e autenticazione."],
  },
  {
    query: "procedura di rilascio",
    scope: "project",
    relevant: ["Il deploy avviene su Cloudflare Workers con D1."],
  },
  {
    query: "motore semantico per similarità",
    scope: "project",
    relevant: ["La ricerca semantica usa embedding vettoriali con Vectorize."],
  },
  {
    query: "archivio temporaneo veloce",
    scope: "professional",
    relevant: ["Il team usa Redis per la cache delle query frequenti."],
  },
  {
    query: "ruolo di sviluppatore",
    scope: "professional",
    relevant: ["Lavora come backend developer con Python."],
  },
  {
    query: "token Bearer autenticazione",
    scope: "professional",
    relevant: ["Conosce l'autenticazione con token Bearer e la sicurezza delle API."],
  },
  { query: "database relazionale", scope: "project", relevant: ["Il progetto usa PostgreSQL come database relazionale."] },
  // No relevant results expected
  { query: "ricetta della torta al cioccolato", relevant: [] },
  { query: "flight booking to Tokyo next week", relevant: [] },
  { query: "PostgreSQL", scope: "personal", relevant: [] },
];
