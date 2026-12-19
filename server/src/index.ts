import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { loadConfig, type AppConfig, type AppEnv } from "./config";
import {
  addObservations,
  createEntities,
  createRelations,
  deleteEntities,
  deleteObservations,
  deleteRelations,
  importJsonl,
  openNodes,
  readGraph,
  SCOPES,
  searchNodes,
  toJsonl,
  type Scope,
} from "./db";
import { CloudflareEmbeddingProvider } from "./embeddings/cloudflare";
import { consumeRebuildSlot, enqueueRebuildVectors, getIndexStatus, reconcileVectorState } from "./indexing/reindex";
import { processVectorSync } from "./indexing/sync";
import { getMemoryPolicy } from "./memory-policy";
import { BUFFYMIND_VERSION } from "./version";
import { searchMemory } from "./search/hybrid";
import { SemanticSearchUnavailableError } from "./search/semantic";
import {
  addObservationsInputSchema,
  createEntitiesInputSchema,
  createRelationsInputSchema,
  deleteEntitiesInputSchema,
  deleteObservationsInputSchema,
  deleteRelationsInputSchema,
  exportMemoryInputSchema,
  getMemoryPolicyInputSchema,
  importMemoryInputSchema,
  indexStatusInputSchema,
  openNodesInputSchema,
  readGraphInputSchema,
  searchMemoryInputSchema,
  searchNodesInputSchema,
  syncIndexInputSchema,
} from "./search/validation";
import { createCloudflareVectorIndex } from "./search/vectorize";

export type Env = AppEnv;
type AuthRole = "member" | "admin";

function text(value: unknown) {
  return {
    content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  };
}

const scopeSchema = z.enum(SCOPES).describe("Memory scope: personal, professional or project. Writes default to personal; reads without scope cover all scopes.");

function searchDependencies(env: Env, config: AppConfig) {
  const semanticEnabled = config.semanticEnabled && Boolean(env.AI && env.VECTORIZE);
  const embeddingProvider =
    semanticEnabled && env.AI
      ? new CloudflareEmbeddingProvider(env.AI, {
          model: config.embeddingModel,
          dimensions: config.embeddingDimensions,
          timeoutMs: config.embeddingTimeoutMs,
          batchSize: config.embeddingBatchSize,
        })
      : null;
  const vectorIndex = semanticEnabled && env.VECTORIZE ? createCloudflareVectorIndex(env.VECTORIZE) : null;
  return { semanticEnabled, embeddingProvider, vectorIndex };
}

function scheduleVectorSync(env: Env, ctx: ExecutionContext, config: AppConfig, upsertLimit = config.syncBatchSize) {
  if (!config.semanticEnabled || !env.AI || !env.VECTORIZE) return;
  const { embeddingProvider, vectorIndex } = searchDependencies(env, config);
  if (!embeddingProvider || !vectorIndex) return;
  const task = processVectorSync({
    db: env.DB,
    vectorIndex,
    embeddingProvider,
    model: config.embeddingModel,
    dimensions: config.embeddingDimensions,
    schemaVersion: config.embeddingSchemaVersion,
    maxAttempts: config.maxAttempts,
    upsertLimit,
    deleteLimit: config.deleteBatchSize,
    vectorTimeoutMs: config.vectorizeTimeoutMs,
    visibilityWindowMs: config.visibilityWindowMs,
  }).catch(() => {
    // The persistent queue keeps the work for later retries; memory writes must not fail.
  });
  ctx.waitUntil(task);
}

function createServer(env: Env, ctx: ExecutionContext, role: AuthRole): McpServer {
  const db = env.DB;
  const config = loadConfig(env);
  const server = new McpServer({ name: "buffymind", version: BUFFYMIND_VERSION });

  server.registerTool(
    "create_entities",
    {
      description: "Create new entities with observations in the knowledge graph. Existing entities are skipped.",
      inputSchema: createEntitiesInputSchema,
    },
    async ({ entities, scope }) => {
      const created = await createEntities(db, scope, entities);
      scheduleVectorSync(env, ctx, config);
      return text({ scope, created });
    },
  );

  server.registerTool(
    "create_relations",
    {
      description: "Create relations between existing entities. Duplicates and missing entities are ignored.",
      inputSchema: createRelationsInputSchema,
    },
    async ({ relations, scope }) => {
      const created = await createRelations(db, scope, relations);
      return text({ scope, created });
    },
  );

  server.registerTool(
    "add_observations",
    {
      description: "Add observations to existing entities. Duplicate observations are skipped.",
      inputSchema: addObservationsInputSchema,
    },
    async ({ observations, scope }) => {
      const results = await addObservations(db, scope, observations);
      scheduleVectorSync(env, ctx, config);
      return text({ scope, results });
    },
  );

  server.registerTool(
    "delete_entities",
    {
      description: "Delete entities with their observations and relations.",
      inputSchema: deleteEntitiesInputSchema,
    },
    async ({ entityNames, scope }) => {
      const deleted = await deleteEntities(db, scope, entityNames);
      scheduleVectorSync(env, ctx, config);
      return text(`Deleted entities (${scope}): ${deleted.join(", ")}`);
    },
  );

  server.registerTool(
    "delete_observations",
    {
      description: "Delete specific observations from entities.",
      inputSchema: deleteObservationsInputSchema,
    },
    async ({ deletions, scope }) => {
      const entities = await deleteObservations(db, scope, deletions);
      scheduleVectorSync(env, ctx, config);
      return text(`Deleted observations from entities (${scope}): ${entities.join(", ")}`);
    },
  );

  server.registerTool(
    "delete_relations",
    {
      description: "Delete specific relations.",
      inputSchema: deleteRelationsInputSchema,
    },
    async ({ relations, scope }) => {
      const count = await deleteRelations(db, scope, relations);
      return text(`Deleted ${count} relation(s) (${scope})`);
    },
  );

  server.registerTool(
    "read_graph",
    {
      description: "Read the knowledge graph. Without scope, returns all scopes.",
      inputSchema: readGraphInputSchema,
    },
    async ({ scope }) => text(await readGraph(db, scope)),
  );

  server.registerTool(
    "search_nodes",
    {
      description: "Search entities, observations and relations by keyword. Without scope, searches all scopes.",
      inputSchema: searchNodesInputSchema,
    },
    async ({ query, scope }) => text(await searchNodes(db, scope, query)),
  );

  server.registerTool(
    "get_memory_policy",
    {
      description:
        "Return the current BuffyMind operational memory policy, its contract, version, and enabled flag. Read-only and stateless; requires no D1, Workers AI, or Vectorize access. Call once at the start of every new conversation unless the bootstrap or optional skill already retrieved it. Follow the policy only when policyId matches, contract is supported, policy is non-empty, and enabled is true; otherwise skip BuffyMind memory operations for the conversation.",
      inputSchema: getMemoryPolicyInputSchema,
    },
    async () => text(getMemoryPolicy({ enabled: config.memoryPolicyEnabled })),
  );

  server.registerTool(
    "search_memory",
    {
      description:
        "Search relevant memory observations. Modes: keyword (FTS5 + BM25), semantic (Workers AI embeddings + Vectorize cosine similarity), hybrid (RRF fusion, default). Returns observation id, text, entity, scope, rank, relevance score and retrieval method. Without scope, searches all scopes. Hybrid automatically falls back to keyword search when semantic search is unavailable.",
      inputSchema: searchMemoryInputSchema,
    },
    async (input) => {
      const dependencies = searchDependencies(env, config);
      try {
        const result = await searchMemory(
          {
            db,
            semanticEnabled: dependencies.semanticEnabled,
            embeddingProvider: dependencies.embeddingProvider,
            vectorIndex: dependencies.vectorIndex,
            minScore: config.semanticMinScore,
            vectorizeTimeoutMs: config.vectorizeTimeoutMs,
            rrfK: config.rrfK,
            schemaVersion: config.embeddingSchemaVersion,
          },
          input,
        );
        return text(result);
      } catch (error) {
        if (error instanceof SemanticSearchUnavailableError) {
          throw new Error(`Semantic search unavailable: ${error.message}`);
        }
        throw error;
      }
    },
  );

  // Maintenance tools are not exposed to the regular memory token unless an
  // explicit admin configuration grants it. This prevents an AI agent from
  // triggering rebuilds or large sync batches by accident.
  if (role === "admin") {
    server.registerTool(
      "index_status",
      {
        description:
          "Administrative tool. Report semantic index status: counts, timestamps, retry/exhausted jobs, model and schema version. Returns counts only, never memory content.",
        inputSchema: indexStatusInputSchema,
      },
      async ({ scope }) => text(await getIndexStatus(db, config, scope)),
    );

    server.registerTool(
      "sync_index",
      {
        description:
          "Administrative tool. Process pending vector index work in bounded batches (default limit 10). Use rebuild=true to re-enqueue all observations of a scope (or all scopes) for re-embedding, for example after a model change or index recreation. Does not modify memory content.",
        inputSchema: syncIndexInputSchema,
      },
      async ({ scope, limit, rebuild, retryExhausted }) => {
        const dependencies = searchDependencies(env, config);
        if (!dependencies.semanticEnabled || !dependencies.embeddingProvider || !dependencies.vectorIndex) {
          const status = await getIndexStatus(db, config, scope);
          return text({
            enabled: false,
            message:
              "Semantic indexing is disabled. Configure the AI and VECTORIZE bindings and keep SEMANTIC_SEARCH_ENABLED enabled.",
            summary: null,
            status,
          });
        }
        if (rebuild) {
          const slot = await consumeRebuildSlot(db, scope, config.rebuildCooldownMs);
          if (!slot.allowed) {
            throw new Error(
              `Rebuild rate limited for this scope. Retry after ${slot.retryAfterSeconds} seconds.`,
            );
          }
          await enqueueRebuildVectors(db, { scope });
        }
        const summary = await processVectorSync({
          db,
          vectorIndex: dependencies.vectorIndex,
          embeddingProvider: dependencies.embeddingProvider,
          model: config.embeddingModel,
          dimensions: config.embeddingDimensions,
          schemaVersion: config.embeddingSchemaVersion,
          maxAttempts: config.maxAttempts,
          scope,
          upsertLimit: limit,
          deleteLimit: config.deleteBatchSize,
          vectorTimeoutMs: config.vectorizeTimeoutMs,
          visibilityWindowMs: config.visibilityWindowMs,
          retryExhausted: retryExhausted === true,
        });
        const status = await getIndexStatus(db, config, scope);
        return text({ enabled: true, rebuild, summary, status });
      },
    );
  }

  server.registerTool(
    "open_nodes",
    {
      description: "Open specific entities by name with their observations and relations.",
      inputSchema: openNodesInputSchema,
    },
    async ({ names, scope }) => text(await openNodes(db, scope, names)),
  );

  server.registerTool(
    "export_memory",
    {
      description: "Export the memory scope as JSONL in @modelcontextprotocol/server-memory format.",
      inputSchema: exportMemoryInputSchema,
    },
    async ({ scope }) => text(toJsonl(await readGraph(db, scope))),
  );

  server.registerTool(
    "import_memory",
    {
      description:
        "Import JSONL in @modelcontextprotocol/server-memory format into a scope. Merge deduplicates, preserves existing data, and skips invalid lines. Replace validates the entire payload first, rejects empty/invalid/dangling input, and atomically replaces the scope.",
      inputSchema: importMemoryInputSchema,
    },
    async ({ jsonl, scope, mode }) => {
      const result = await importJsonl(db, scope, jsonl, mode);
      scheduleVectorSync(env, ctx, config);
      return text({ scope, mode, ...result });
    },
  );

  return server;
}

async function tokenEquals(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function authorize(request: Request, env: Env): Promise<AuthRole | null> {
  const expected = env.MCP_TOKEN;
  if (!expected) return null;
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const provided = match[1].trim();
  if (!provided) return null;
  if (env.MCP_ADMIN_TOKEN && (await tokenEquals(provided, env.MCP_ADMIN_TOKEN))) {
    return "admin";
  }
  if (await tokenEquals(provided, expected)) {
    const adminFlag = env.ADMIN_TOOLS_ENABLED?.trim().toLowerCase();
    return adminFlag === "true" ? "admin" : "member";
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/identity") {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      const identityRole = await authorize(request, env);
      if (!identityRole) {
        return new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      if (identityRole !== "admin") return new Response("Not found", { status: 404 });
      return new Response(
        JSON.stringify({
          service: "buffymind",
          environment: env.ENVIRONMENT ?? "production",
          stagingId: env.STAGING_ID ?? null,
        }),
        {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        },
      );
    }
    if (pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const role = await authorize(request, env);
    if (!role) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": 'Bearer realm="buffymind"',
        },
      });
    }
    const handler = createMcpHandler(() => createServer(env, ctx, role), { route: "/mcp" });
    return handler(request, env, ctx);
  },

  /**
   * Cron Trigger handler. Recovers pending, retrying and stale vector index
   * work in bounded batches. Claim leases prevent overlapping runs from
   * processing the same rows; the persistent D1 queues remain the source of
   * truth. Keyword search and memory writes never depend on this handler.
   */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const config = loadConfig(env);
    if (!config.semanticEnabled) return;
    const { embeddingProvider, vectorIndex } = searchDependencies(env, config);
    if (!embeddingProvider || !vectorIndex) return;
    const task = (async () => {
      await reconcileVectorState(env.DB, {
        model: config.embeddingModel,
        dimensions: config.embeddingDimensions,
        schemaVersion: config.embeddingSchemaVersion,
        limit: config.cronBatchSize * 2,
      });
      await processVectorSync({
        db: env.DB,
        vectorIndex,
        embeddingProvider,
        model: config.embeddingModel,
        dimensions: config.embeddingDimensions,
        schemaVersion: config.embeddingSchemaVersion,
        maxAttempts: config.maxAttempts,
        upsertLimit: config.cronBatchSize,
        deleteLimit: config.deleteBatchSize,
        vectorTimeoutMs: config.vectorizeTimeoutMs,
        visibilityWindowMs: config.visibilityWindowMs,
      });
    })().catch(() => {
      // Keep the cron invocation quiet; pending work stays in D1 for the next run.
    });
    ctx.waitUntil(task);
    await task;
  },
};
