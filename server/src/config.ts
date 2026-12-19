import { EMBEDDING_SCHEMA_VERSION } from "./embeddings/provider";

export const DEFAULT_EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const DEFAULT_EMBEDDING_DIMENSIONS = 1024;
export const DEFAULT_EMBEDDING_TIMEOUT_MS = 8000;
export const DEFAULT_VECTORIZE_TIMEOUT_MS = 5000;
export const DEFAULT_EMBEDDING_BATCH_SIZE = 16;
export const DEFAULT_SYNC_BATCH_SIZE = 10;
export const DEFAULT_DELETE_BATCH_SIZE = 100;
export const DEFAULT_SEMANTIC_MIN_SCORE = 0.5;
export const DEFAULT_RRF_K = 60;
export const MAX_SEARCH_LIMIT = 20;
export const DEFAULT_MAX_ATTEMPTS = 8;
export const DEFAULT_CRON_BATCH_SIZE = 10;
export const DEFAULT_VISIBILITY_WINDOW_MS = 180_000;
export const DEFAULT_REBUILD_COOLDOWN_MS = 10 * 60_000;
export const MAX_IMPORT_JSONL_CHARS = 1_000_000;

export interface AppEnv {
  DB: D1Database;
  /** Deployment identity exposed only to admin-authenticated checks. */
  ENVIRONMENT?: string;
  STAGING_ID?: string;
  MCP_TOKEN?: string;
  /** Optional dedicated secret. When set, maintenance tools require this token. */
  MCP_ADMIN_TOKEN?: string;
  /** Explicit opt-in for single-token deployments: grants maintenance tools to MCP_TOKEN. */
  ADMIN_TOOLS_ENABLED?: string;
  /** Set to false/0/off/no to make get_memory_policy return enabled: false. Behavioral opt-out only; not an authorization boundary. */
  MEMORY_POLICY_ENABLED?: string;
  AI?: Ai;
  VECTORIZE?: VectorizeIndex;
  SEMANTIC_SEARCH_ENABLED?: string;
  SEMANTIC_MIN_SCORE?: string;
  EMBEDDING_MODEL?: string;
  EMBEDDING_DIMENSIONS?: string;
  EMBEDDING_TIMEOUT_MS?: string;
  VECTORIZE_TIMEOUT_MS?: string;
  EMBEDDING_BATCH_SIZE?: string;
  SYNC_BATCH_SIZE?: string;
  SYNC_MAX_ATTEMPTS?: string;
  CRON_BATCH_SIZE?: string;
  VECTORIZE_VISIBILITY_WINDOW_MS?: string;
  REBUILD_COOLDOWN_MS?: string;
}

export interface AppConfig {
  embeddingModel: string;
  embeddingDimensions: number;
  embeddingSchemaVersion: string;
  embeddingTimeoutMs: number;
  vectorizeTimeoutMs: number;
  embeddingBatchSize: number;
  syncBatchSize: number;
  deleteBatchSize: number;
  semanticMinScore: number;
  rrfK: number;
  semanticBindingsPresent: boolean;
  semanticEnabled: boolean;
  maxAttempts: number;
  cronBatchSize: number;
  visibilityWindowMs: number;
  rebuildCooldownMs: number;
  adminToolsEnabled: boolean;
  memoryPolicyEnabled: boolean;
}

function parseNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "string" || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  return Math.floor(parseNumber(value, fallback, min, max));
}

export function loadConfig(env: AppEnv): AppConfig {
  const semanticBindingsPresent = Boolean(env.AI && env.VECTORIZE);
  const flag = env.SEMANTIC_SEARCH_ENABLED?.trim().toLowerCase();
  const explicitlyDisabled = flag === "false" || flag === "0" || flag === "off" || flag === "no";
  const model = env.EMBEDDING_MODEL?.trim();
  const adminFlag = env.ADMIN_TOOLS_ENABLED?.trim().toLowerCase();
  const policyFlag = env.MEMORY_POLICY_ENABLED?.trim().toLowerCase();
  const policyDisabled = policyFlag === "false" || policyFlag === "0" || policyFlag === "off" || policyFlag === "no";

  return {
    embeddingModel: model || DEFAULT_EMBEDDING_MODEL,
    embeddingDimensions: parseInteger(env.EMBEDDING_DIMENSIONS, DEFAULT_EMBEDDING_DIMENSIONS, 1, 4096),
    embeddingSchemaVersion: EMBEDDING_SCHEMA_VERSION,
    embeddingTimeoutMs: parseInteger(env.EMBEDDING_TIMEOUT_MS, DEFAULT_EMBEDDING_TIMEOUT_MS, 500, 60_000),
    vectorizeTimeoutMs: parseInteger(env.VECTORIZE_TIMEOUT_MS, DEFAULT_VECTORIZE_TIMEOUT_MS, 500, 60_000),
    embeddingBatchSize: parseInteger(env.EMBEDDING_BATCH_SIZE, DEFAULT_EMBEDDING_BATCH_SIZE, 1, 100),
    syncBatchSize: parseInteger(env.SYNC_BATCH_SIZE, DEFAULT_SYNC_BATCH_SIZE, 1, 50),
    deleteBatchSize: DEFAULT_DELETE_BATCH_SIZE,
    semanticMinScore: parseNumber(env.SEMANTIC_MIN_SCORE, DEFAULT_SEMANTIC_MIN_SCORE, 0, 1),
    rrfK: DEFAULT_RRF_K,
    semanticBindingsPresent,
    semanticEnabled: semanticBindingsPresent && !explicitlyDisabled,
    maxAttempts: parseInteger(env.SYNC_MAX_ATTEMPTS, DEFAULT_MAX_ATTEMPTS, 1, 50),
    cronBatchSize: parseInteger(env.CRON_BATCH_SIZE, DEFAULT_CRON_BATCH_SIZE, 1, 50),
    visibilityWindowMs: parseInteger(
      env.VECTORIZE_VISIBILITY_WINDOW_MS,
      DEFAULT_VISIBILITY_WINDOW_MS,
      0,
      3_600_000,
    ),
    rebuildCooldownMs: parseInteger(env.REBUILD_COOLDOWN_MS, DEFAULT_REBUILD_COOLDOWN_MS, 0, 86_400_000),
    adminToolsEnabled: adminFlag === "true",
    memoryPolicyEnabled: !policyDisabled,
  };
}
