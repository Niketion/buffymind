import { beforeAll, describe, expect, it } from "vitest";

/**
 * Opt-in integration tests for a REAL Cloudflare staging deployment.
 *
 * They are skipped unless ALL of these environment variables are set:
 *   BUFFYMIND_RUN_REMOTE_TESTS=1
 *   BUFFYMIND_STAGING_URL=https://<staging-worker>/mcp
 *   BUFFYMIND_STAGING_TOKEN=<staging MCP_TOKEN>
 *   BUFFYMIND_STAGING_ADMIN_TOKEN=<staging MCP_ADMIN_TOKEN>
 *   BUFFYMIND_STAGING_ID=<explicit staging identity from /identity>
 *
 * The suite verifies the deployment identity through the admin-only /identity
 * endpoint (not only the hostname), uses synthetic data only (names prefixed
 * with "staging-test-"), and deletes what it creates. It is never run
 * automatically and must never point at the production instance.
 */
const runFlag = process.env.BUFFYMIND_RUN_REMOTE_TESTS === "1";
const url = process.env.BUFFYMIND_STAGING_URL;
const token = process.env.BUFFYMIND_STAGING_TOKEN;
const adminToken = process.env.BUFFYMIND_STAGING_ADMIN_TOKEN;
const stagingId = process.env.BUFFYMIND_STAGING_ID;
const expectedHost = process.env.BUFFYMIND_STAGING_HOST;

if (runFlag) {
  const missing: string[] = [];
  if (!url) missing.push("BUFFYMIND_STAGING_URL");
  if (!token) missing.push("BUFFYMIND_STAGING_TOKEN");
  if (!adminToken) missing.push("BUFFYMIND_STAGING_ADMIN_TOKEN");
  if (!stagingId) missing.push("BUFFYMIND_STAGING_ID");
  if (missing.length > 0) {
    throw new Error(`Remote staging tests enabled but missing: ${missing.join(", ")}`);
  }
}
const enabled = runFlag;

function parseBody(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  let last: any = null;
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      last = JSON.parse(data);
      if (last && last.id !== undefined) return last;
    } catch {
      // ignore
    }
  }
  return last;
}

async function post(body: unknown, authToken?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  const res = await fetch(url!, { method: "POST", headers, body: JSON.stringify(body) });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

async function rpc(method: string, params: unknown, id?: number, authToken = token) {
  const body = id === undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
  const res = await post(body, authToken);
  if (!res.ok || res.status >= 300) throw new Error(`HTTP ${res.status}: ${res.text.slice(0, 200)}`);
  if (id === undefined) return null;
  const parsed = parseBody(res.text);
  if (!parsed) throw new Error("Invalid MCP response");
  if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
  return parsed.result;
}

async function callTool(name: string, args: Record<string, unknown>, authToken = token) {
  // The staging MCP handler is stateless: each tool call is one HTTP request.
  // An explicit initialize handshake is still verified once in the first test.
  const result = await rpc("tools/call", { name, arguments: args }, 2, authToken);
  const textPart = (result?.content || []).find((item: any) => item && item.type === "text");
  if (result?.isError) throw new Error(textPart?.text || "Tool error");
  return String(textPart?.text ?? "");
}

async function initializeHandshake(authToken = token) {
  const init = await rpc(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "buffymind-staging-test", version: "1.2.0" },
    },
    1,
    authToken,
  );
  await rpc("notifications/initialized", {}, undefined, authToken);
  return init;
}

async function listTools(authToken = token): Promise<string[]> {
  const result = await rpc("tools/list", {}, 3, authToken);
  return (result?.tools || []).map((tool: { name: string }) => tool.name);
}

function identityUrl(): string {
  const parsed = new URL(url!);
  parsed.pathname = "/identity";
  parsed.search = "";
  return parsed.toString();
}

async function fetchIdentity(authToken?: string) {
  const headers: Record<string, string> = {};
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  const res = await fetch(identityUrl(), { headers });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // ignore
  }
  return { status: res.status, json, text };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(
  label: string,
  check: () => Promise<T | null | false | undefined>,
  timeoutMs = 60_000,
  initialDelayMs = 1000,
  maxDelayMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let delay = initialDelayMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value !== null && value !== false && value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(Math.min(delay, Math.max(0, deadline - Date.now())));
    delay = Math.min(maxDelayMs, Math.round(delay * 1.5));
  }
  throw new Error(
    `Timed out waiting for ${label}${lastError instanceof Error ? `: ${lastError.message}` : ""}`,
  );
}

async function waitForSearch(
  args: Record<string, unknown>,
  predicate: (parsed: any) => boolean,
  label: string,
  timeoutMs = 240_000,
) {
  return waitFor(
    label,
    async () => {
      const parsed = await search(args);
      return predicate(parsed) ? parsed : null;
    },
    timeoutMs,
    4000,
    20_000,
  );
}

async function getStatus(scope?: string) {
  const text = await callTool("index_status", scope ? { scope } : {}, adminToken);
  return JSON.parse(text);
}

async function syncAndWait(scope?: string, timeoutMs = 90_000) {
  return waitFor(
    `index sync${scope ? ` (${scope})` : ""}`,
    async () => {
      const status = await getStatus(scope);
      const complete =
        status.pendingUpserts === 0 &&
        status.pendingDeletes === 0 &&
        (status.pendingTombstones ?? 0) === 0 &&
        status.exhaustedUpserts === 0 &&
        status.exhaustedDeletes === 0 &&
        status.incompatibleVectors === 0 &&
        status.indexed >= status.observations &&
        (status.pendingVisibility ?? 0) === 0;
      if (complete) return status;
      const hasWork =
        status.pendingUpserts > 0 ||
        status.pendingDeletes > 0 ||
        (status.pendingTombstones ?? 0) > 0 ||
        status.exhaustedUpserts > 0 ||
        status.exhaustedDeletes > 0;
      if (hasWork) {
        await callTool(
          "sync_index",
          {
            ...(scope ? { scope } : {}),
            limit: 50,
            ...(status.exhaustedUpserts > 0 || status.exhaustedDeletes > 0
              ? { retryExhausted: true }
              : {}),
          },
          adminToken,
        );
      }
      return null;
    },
    timeoutMs,
  );
}

async function search(args: Record<string, unknown>, authToken = token) {
  return JSON.parse(await callTool("search_memory", args, authToken));
}

describe.skipIf(!enabled)("remote staging integration (synthetic data only)", () => {
  beforeAll(async () => {
    const hostname = new URL(url!).hostname;
    if (process.env.BUFFYMIND_PRODUCTION_HOST && hostname === process.env.BUFFYMIND_PRODUCTION_HOST) {
      throw new Error("Refusing to run remote tests against the production host.");
    }
    if (expectedHost && hostname !== expectedHost) {
      throw new Error("BUFFYMIND_STAGING_URL hostname does not match BUFFYMIND_STAGING_HOST.");
    }
    const anonymous = await fetchIdentity();
    expect(anonymous.status).toBe(401);
    const member = await fetchIdentity(token);
    expect(member.status).toBe(404);
    const identity = await fetchIdentity(adminToken);
    expect(identity.status).toBe(200);
    expect(identity.json?.service).toBe("buffymind");
    expect(identity.json?.environment).toBe("staging");
    expect(identity.json?.stagingId).toBe(stagingId);
  });

  it("performs the MCP initialize handshake, rejects invalid tokens and enforces member/admin tool separation", async () => {
    const init = await initializeHandshake();
    expect(init?.serverInfo ?? init?.protocolVersion ?? init).toBeTruthy();
    const missing = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(missing.status).toBe(401);
    const wrong = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "invalid-token");
    expect(wrong.status).toBe(401);

    const memberTools = await listTools();
    expect(memberTools).toContain("search_memory");
    expect(memberTools).toContain("create_entities");
    expect(memberTools).not.toContain("sync_index");
    expect(memberTools).not.toContain("index_status");

    const adminTools = await listTools(adminToken);
    expect(adminTools).toContain("sync_index");
    expect(adminTools).toContain("index_status");
    const statusText = await callTool("index_status", {}, adminToken);
    const status = JSON.parse(statusText);
    expect(status).toHaveProperty("observations");
    expect(status).toHaveProperty("pendingTombstones");
    expect(statusText).not.toContain("staging-test-");

    await expect(callTool("sync_index", {}, token)).rejects.toThrow();
  });

  it("supports waitUntil auto-sync, keyword, semantic paraphrase, hybrid, scope isolation and immediate deletion", { timeout: 600_000 }, async () => {
    const marker = `staging-test-${Date.now()}-a`;
    const entityName = `${marker}-entity`;
    const obsPrimary = `${marker}-alpha Il progetto usa PostgreSQL come database relazionale per i dati strutturati.`;
    const obsParaphrase = `${marker}-beta La ricerca semantica usa embedding vettoriali con Vectorize.`;
    try {
      const created = await callTool("create_entities", {
        scope: "project",
        entities: [
          {
            name: entityName,
            entityType: "note",
            observations: [obsPrimary, obsParaphrase],
          },
        ],
      });
      expect(created).toContain("project");

      // waitUntil automatic sync: no explicit sync_index is called here.
      const autoStatus = await waitFor(
        "waitUntil automatic indexing",
        async () => {
          const status = await getStatus("project");
          const complete =
            status.indexed >= 2 &&
            status.pendingUpserts === 0 &&
            status.pendingDeletes === 0 &&
            (status.pendingTombstones ?? 0) === 0 &&
            (status.pendingVisibility ?? 0) === 0;
          return complete ? status : null;
        },
        120_000,
      );
      expect(autoStatus.observations).toBeGreaterThanOrEqual(2);

      // Immediate keyword search.
      const keyword = await search({ query: `${marker}-alpha`, scope: "project", mode: "keyword", limit: 5 });
      expect(keyword.usedMode).toBe("keyword");
      expect(keyword.results.some((item: { content: string }) => item.content === obsPrimary)).toBe(true);

      // Scope isolation.
      const wrongScope = await search({ query: `${marker}-alpha`, scope: "personal", mode: "keyword", limit: 5 });
      expect(wrongScope.results).toEqual([]);

      // Semantic paraphrase retrieval with real BGE-M3 + Vectorize. The probe
      // waits for actual vector search availability, not only empty D1 queues.
      const semantic = await waitForSearch(
        {
          query: "dove vengono conservati i dati strutturati del progetto",
          scope: "project",
          mode: "semantic",
          limit: 5,
        },
        (parsed) =>
          parsed.usedMode === "semantic" &&
          parsed.results.some((item: { content: string }) => item.content === obsPrimary),
        "semantic paraphrase availability",
      );
      expect(semantic.usedMode).toBe("semantic");

      // Effective hybrid search (not keyword fallback) for a paraphrase query.
      const hybrid = await waitForSearch(
        {
          query: "motore semantico per similarità vettoriale",
          scope: "project",
          mode: "hybrid",
          limit: 5,
        },
        (parsed) =>
          parsed.usedMode === "hybrid" &&
          parsed.fallback === false &&
          parsed.results.some((item: { content: string }) => item.content === obsParaphrase),
        "hybrid semantic availability",
      );
      expect(hybrid.fallback).toBe(false);
      expect(hybrid.results.every((item: { scope: string }) => item.scope === "project")).toBe(true);

      // Invalid scope rejected by input validation.
      await expect(callTool("search_memory", { query: "x", scope: "work" })).rejects.toThrow();

      // Deletion is immediately visible in keyword and hybrid search results.
      await callTool("delete_observations", {
        scope: "project",
        deletions: [{ entityName, observations: [obsPrimary] }],
      });
      const afterDeleteKeyword = await search({
        query: `${marker}-alpha`,
        scope: "project",
        mode: "keyword",
        limit: 5,
      });
      expect(afterDeleteKeyword.results).toEqual([]);
      const afterDeleteHybrid = await search({
        query: `${marker}-alpha`,
        scope: "project",
        mode: "hybrid",
        limit: 5,
      });
      expect(afterDeleteHybrid.results.some((item: { content: string }) => item.content === obsPrimary)).toBe(
        false,
      );

      const synced = await syncAndWait("project");
      expect(synced.pendingDeletes).toBe(0);
      expect(synced.pendingTombstones ?? 0).toBe(0);
      const afterDeleteSemantic = await search({
        query: "dati strutturati del progetto",
        scope: "project",
        mode: "semantic",
        limit: 5,
      });
      expect(
        afterDeleteSemantic.results.some((item: { content: string }) => item.content === obsPrimary),
      ).toBe(false);
    } finally {
      await callTool("delete_entities", { scope: "project", entityNames: [entityName] });
      await syncAndWait("project").catch(() => undefined);
    }
  });

  it("supports import merge, entity type change reindexing, replace and rebuild", { timeout: 900_000 }, async () => {
    const marker = `staging-test-${Date.now()}-b`;
    const entityName = `${marker}-import`;
    const content = `${marker} Il progetto usa PostgreSQL come database relazionale.`;
    const replacementName = `${marker}-replace`;
    const replacementContent = `${marker} Vectorize archivia embedding per la ricerca semantica.`;
    try {
      const mergeJsonl = JSON.stringify({
        type: "entity",
        name: entityName,
        entityType: "note",
        observations: [content],
      });
      const merged = JSON.parse(await callTool("import_memory", { jsonl: mergeJsonl, scope: "project", mode: "merge" }));
      expect(merged.entities).toBe(1);
      await syncAndWait("project");
      const semanticBefore = await waitForSearch(
        {
          query: "database relazionale dati strutturati",
          scope: "project",
          mode: "semantic",
          limit: 5,
        },
        (parsed) => parsed.results.some((item: { content: string }) => item.content === content),
        "merge import semantic availability",
      );
      expect(semanticBefore.results.length).toBeGreaterThan(0);

      // Same entity type in merge must not enqueue reindexing.
      await callTool("import_memory", { jsonl: mergeJsonl, scope: "project", mode: "merge" });
      const sameTypeStatus = await getStatus("project");
      expect(sameTypeStatus.pendingUpserts).toBe(0);

      // Changing entity type invalidates vector state and enqueues the observation.
      const changedJsonl = JSON.stringify({
        type: "entity",
        name: entityName,
        entityType: "technology",
        observations: [content],
      });
      await callTool("import_memory", { jsonl: changedJsonl, scope: "project", mode: "merge" });
      const changedStatus = await getStatus("project");
      expect(changedStatus.pendingUpserts).toBeGreaterThanOrEqual(1);
      expect(changedStatus.indexed).toBe(0);
      const unchangedGraph = JSON.parse(
        await callTool("open_nodes", { names: [entityName], scope: "project" }),
      );
      expect(unchangedGraph.entities[0]).toMatchObject({
        name: entityName,
        entityType: "technology",
        observations: [content],
      });
      await syncAndWait("project");
      const semanticAfter = await waitForSearch(
        {
          query: "database relazionale dati strutturati",
          scope: "project",
          mode: "semantic",
          limit: 5,
        },
        (parsed) =>
          parsed.results.some(
            (item: { content: string; entityType: string }) =>
              item.content === content && item.entityType === "technology",
          ),
        "entity type change reindex availability",
      );
      expect(semanticAfter.results.length).toBeGreaterThan(0);

      // Rebuild re-enqueues and is rate limited by the cooldown.
      const rebuild = JSON.parse(
        await callTool("sync_index", { scope: "project", rebuild: true, limit: 50 }, adminToken),
      );
      expect(rebuild.enabled).toBe(true);
      expect(rebuild.rebuild).toBe(true);
      await expect(
        callTool("sync_index", { scope: "project", rebuild: true }, adminToken),
      ).rejects.toThrow(/rate limited/i);
      await syncAndWait("project");

      // Replace clears the scope and reindexes the new synthetic entity.
      const replaceJsonl = JSON.stringify({
        type: "entity",
        name: replacementName,
        entityType: "technology",
        observations: [replacementContent],
      });
      const replaced = JSON.parse(
        await callTool("import_memory", { jsonl: replaceJsonl, scope: "project", mode: "replace" }),
      );
      expect(replaced.entities).toBe(1);
      const oldKeyword = await search({ query: `${marker}-import`, scope: "project", mode: "keyword", limit: 5 });
      expect(oldKeyword.results).toEqual([]);
      await syncAndWait("project");
      const replacementSemantic = await waitForSearch(
        {
          query: "archivio vettoriale per la ricerca semantica",
          scope: "project",
          mode: "semantic",
          limit: 5,
        },
        (parsed) =>
          parsed.results.some((item: { content: string }) => item.content === replacementContent),
        "replace import semantic availability",
      );
      expect(replacementSemantic.results.length).toBeGreaterThan(0);
    } finally {
      await callTool("delete_entities", { scope: "project", entityNames: [entityName, replacementName] });
      await syncAndWait("project").catch(() => undefined);
    }
  });

  it("isolates all three scopes end to end with real semantic search", { timeout: 600_000 }, async () => {
    const marker = `staging-test-${Date.now()}-c`;
    const entityName = `${marker}-scopes`;
    const observations = {
      personal: `${marker} Preferisce risposte brevi e sintetiche.`,
      professional: `${marker} Lavora come backend developer con Python.`,
      project: `${marker} Il deploy avviene su Cloudflare Workers con D1.`,
    };
    try {
      for (const scope of ["personal", "professional", "project"] as const) {
        await callTool("create_entities", {
          scope,
          entities: [{ name: entityName, entityType: "note", observations: [observations[scope]] }],
        });
      }
      await syncAndWait();
      for (const scope of ["personal", "professional", "project"] as const) {
        const result = await waitForSearch(
          {
            query: `${marker} informazione sintetica`,
            scope,
            mode: "hybrid",
            limit: 5,
          },
          (parsed) =>
            parsed.usedMode === "hybrid" &&
            parsed.fallback === false &&
            parsed.results.some((item: { content: string }) => item.content === observations[scope]),
          `scope ${scope} hybrid availability`,
        );
        expect(result.results.every((item: { scope: string }) => item.scope === scope)).toBe(true);
      }
      const semanticProject = await waitForSearch(
        {
          query: "pubblicazione del servizio serverless",
          scope: "project",
          mode: "semantic",
          limit: 5,
        },
        (parsed) =>
          parsed.results.some((item: { content: string }) => item.content === observations.project),
        "project semantic availability",
      );
      expect(semanticProject.results.every((item: { scope: string }) => item.scope === "project")).toBe(true);
    } finally {
      for (const scope of ["personal", "professional", "project"] as const) {
        await callTool("delete_entities", { scope, entityNames: [entityName] });
      }
      await syncAndWait().catch(() => undefined);
    }
  });
});
