import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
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

export interface Env {
  DB: D1Database;
  MCP_TOKEN?: string;
}

function text(value: unknown) {
  return {
    content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  };
}

function scopeOrDefault(scope: Scope | undefined): Scope {
  return scope ?? "personal";
}

const scopeSchema = z.enum(SCOPES).describe("Memory scope: personal, professional or project. Writes default to personal; reads without scope cover all scopes.");

const scopeOptional = scopeSchema.optional();
const scopeWrite = scopeSchema.default("personal");

function createServer(db: D1Database): McpServer {
  const server = new McpServer({ name: "buffymind", version: "1.0.0" });

  server.registerTool(
    "create_entities",
    {
      description: "Create new entities with observations in the knowledge graph. Existing entities are skipped.",
      inputSchema: z.object({
        entities: z.array(
          z.object({
            name: z.string(),
            entityType: z.string(),
            observations: z.array(z.string()).optional(),
          }),
        ),
        scope: scopeWrite,
      }),
    },
    async ({ entities, scope }) => {
      const created = await createEntities(db, scope, entities);
      return text({ scope, created });
    },
  );

  server.registerTool(
    "create_relations",
    {
      description: "Create relations between existing entities. Duplicates and missing entities are ignored.",
      inputSchema: z.object({
        relations: z.array(
          z.object({
            from: z.string(),
            to: z.string(),
            relationType: z.string(),
          }),
        ),
        scope: scopeWrite,
      }),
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
      inputSchema: z.object({
        observations: z.array(
          z.object({
            entityName: z.string(),
            contents: z.array(z.string()),
          }),
        ),
        scope: scopeWrite,
      }),
    },
    async ({ observations, scope }) => {
      const results = await addObservations(db, scope, observations);
      return text({ scope, results });
    },
  );

  server.registerTool(
    "delete_entities",
    {
      description: "Delete entities with their observations and relations.",
      inputSchema: z.object({
        entityNames: z.array(z.string()),
        scope: scopeWrite,
      }),
    },
    async ({ entityNames, scope }) => {
      const deleted = await deleteEntities(db, scope, entityNames);
      return text(`Deleted entities (${scope}): ${deleted.join(", ")}`);
    },
  );

  server.registerTool(
    "delete_observations",
    {
      description: "Delete specific observations from entities.",
      inputSchema: z.object({
        deletions: z.array(
          z.object({
            entityName: z.string(),
            observations: z.array(z.string()),
          }),
        ),
        scope: scopeWrite,
      }),
    },
    async ({ deletions, scope }) => {
      const entities = await deleteObservations(db, scope, deletions);
      return text(`Deleted observations from entities (${scope}): ${entities.join(", ")}`);
    },
  );

  server.registerTool(
    "delete_relations",
    {
      description: "Delete specific relations.",
      inputSchema: z.object({
        relations: z.array(
          z.object({
            from: z.string(),
            to: z.string(),
            relationType: z.string(),
          }),
        ),
        scope: scopeWrite,
      }),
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
      inputSchema: z.object({ scope: scopeOptional }),
    },
    async ({ scope }) => text(await readGraph(db, scope)),
  );

  server.registerTool(
    "search_nodes",
    {
      description: "Search entities, observations and relations by keyword. Without scope, searches all scopes.",
      inputSchema: z.object({
        query: z.string(),
        scope: scopeOptional,
      }),
    },
    async ({ query, scope }) => text(await searchNodes(db, scope, query)),
  );

  server.registerTool(
    "open_nodes",
    {
      description: "Open specific entities by name with their observations and relations.",
      inputSchema: z.object({
        names: z.array(z.string()),
        scope: scopeOptional,
      }),
    },
    async ({ names, scope }) => text(await openNodes(db, scope, names)),
  );

  server.registerTool(
    "export_memory",
    {
      description: "Export the memory scope as JSONL in @modelcontextprotocol/server-memory format.",
      inputSchema: z.object({ scope: scopeWrite }),
    },
    async ({ scope }) => text(toJsonl(await readGraph(db, scope))),
  );

  server.registerTool(
    "import_memory",
    {
      description: "Import JSONL in @modelcontextprotocol/server-memory format into a scope. Deduplicates with merge; replace clears the scope first.",
      inputSchema: z.object({
        jsonl: z.string(),
        scope: scopeWrite,
        mode: z.enum(["merge", "replace"]).default("merge"),
      }),
    },
    async ({ jsonl, scope, mode }) => {
      const result = await importJsonl(db, scope, jsonl, mode);
      return text({ scope, mode, ...result });
    },
  );

  return server;
}

async function authorize(request: Request, env: Env): Promise<boolean> {
  const expected = env.MCP_TOKEN;
  if (!expected) return false;
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;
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

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== "/mcp") return new Response("Not found", { status: 404 });
    if (!(await authorize(request, env))) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": 'Bearer realm="buffymind"',
        },
      });
    }
    const handler = createMcpHandler(() => createServer(env.DB), { route: "/mcp" });
    return handler(request, env, ctx);
  },
};
