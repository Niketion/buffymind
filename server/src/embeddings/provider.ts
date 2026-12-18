export const MAX_EMBEDDING_INPUT_CHARS = 8000;
export const MAX_QUERY_EMBEDDING_CHARS = 2000;
/** Version of the embedding text/hash contract. Bump to force a full re-embedding. */
export const EMBEDDING_SCHEMA_VERSION = "v1";

export interface EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export class EmbeddingUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmbeddingUnavailableError";
  }
}

export function truncateEmbeddingInput(text: string, maxChars = MAX_EMBEDDING_INPUT_CHARS): string {
  const trimmed = text.trim();
  return trimmed.length > maxChars ? trimmed.slice(0, maxChars) : trimmed;
}

/**
 * Builds the text embedded for one observation. Entity name and type are
 * included as context so the vector carries the entity identity as well as
 * the observation content. The original observation stays authoritative in D1.
 */
export function buildObservationEmbeddingText(entityName: string, entityType: string, content: string): string {
  return truncateEmbeddingInput(`${entityName} (${entityType})\n${content}`);
}

/** Input for the content hash. Includes the schema version so a schema bump invalidates old vectors. */
export function embeddingHashInput(text: string, schemaVersion = EMBEDDING_SCHEMA_VERSION): string {
  return `${schemaVersion}\n${text}`;
}

export function validateEmbeddingVector(vector: unknown, dimensions: number): vector is number[] {
  return (
    Array.isArray(vector) &&
    vector.length === dimensions &&
    vector.every((value) => typeof value === "number" && Number.isFinite(value))
  );
}
