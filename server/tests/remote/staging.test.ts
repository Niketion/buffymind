import { describe, expect, it } from "vitest";

/**
 * Opt-in integration tests for a REAL Cloudflare staging deployment.
 *
 * They are skipped unless ALL of these environment variables are set:
 *   BUFFYMIND_RUN_REMOTE_TESTS=1
 *   BUFFYMIND_STAGING_URL=https://<staging-worker>/mcp
 *   BUFFYMIND_STAGING_TOKEN=<staging MCP_TOKEN>
 * Optional:
 *   BUFFYMIND_STAGING_ADMIN_TOKEN=<staging MCP_ADMIN_TOKEN>
 *
 * The suite uses synthetic data only (names prefixed with "staging-test-") and
 * deletes what it creates. It is never run automatically and must never point
 * at the production instance.
 */
const url = process.env.BUFFYMIND_STAGING_URL;
const token = process.env.BUFFYMIND_STAGING_TOKEN;
const adminToken = process.env.BUFFYMIND_STAGING_ADMIN_TOKEN;
const enabled =
  process.env.BUFFYMIND_RUN_REMOTE_TESTS === "1" && Boolean(url) && Boolean(token);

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
  return { status: res.status, text: await res.text() };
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
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "buffymind-staging-test", version: "1.0.0" },
  }, 1, authToken);
  await rpc("notifications/initialized", {}, undefined, authToken);
  const result = await rpc("tools/call", { name, arguments: args }, 2, authToken);
  const textPart = (result?.content || []).find((item: any) => item && item.type === "text");
  if (result?.isError) throw new Error(textPart?.text || "Tool error");
  return String(textPart?.text ?? "");
}

async function listTools(authToken = token): Promise<string[]> {
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "buffymind-staging-test", version: "1.0.0" },
  }, 1, authToken);
  await rpc("notifications/initialized", {}, undefined, authToken);
  const result = await rpc("tools/list", {}, 3, authToken);
  return (result?.tools || []).map((tool: { name: string }) => tool.name);
}

describe.skipIf(!enabled)("remote staging integration (synthetic data only)", () => {
  it("rejects missing or invalid tokens", async () => {
    const missing = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(missing.status).toBe(401);
    const wrong = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "invalid-token");
    expect(wrong.status).toBe(401);
  });

  it("hides administrative tools from the regular token and exposes them only with the admin token", async () => {
    const memberTools = await listTools();
    expect(memberTools).toContain("search_memory");
    expect(memberTools).not.toContain("sync_index");
    expect(memberTools).not.toContain("index_status");
    if (adminToken) {
      const adminTools = await listTools(adminToken);
      expect(adminTools).toContain("sync_index");
      expect(adminTools).toContain("index_status");
      const status = await callTool("index_status", {}, adminToken);
      const parsed = JSON.parse(status);
      expect(parsed).toHaveProperty("observations");
      expect(status).not.toContain("staging-test-");
    }
  });

  it("writes, searches with keyword fallback semantics and deletes synthetic data in the right scope", async () => {
    const marker = `staging-test-${Date.now()}`;
    const entityName = `${marker}-entity`;
    const observation = `${marker} synthetic staging observation about PostgreSQL and Vectorize.`;
    try {
      const created = await callTool("create_entities", {
        scope: "project",
        entities: [{ name: entityName, entityType: "note", observations: [observation] }],
      });
      expect(created).toContain("project");

      const keyword = JSON.parse(
        await callTool("search_memory", {
          query: marker,
          scope: "project",
          mode: "keyword",
          limit: 5,
        }),
      );
      expect(keyword.usedMode).toBe("keyword");
      expect(keyword.results.some((item: { content: string }) => item.content === observation)).toBe(true);

      const hybrid = JSON.parse(
        await callTool("search_memory", {
          query: marker,
          scope: "project",
          mode: "hybrid",
          limit: 5,
        }),
      );
      expect(["keyword", "hybrid"]).toContain(hybrid.usedMode);
      expect(hybrid.results.every((item: { scope: string }) => item.scope === "project")).toBe(true);

      const wrongScope = JSON.parse(
        await callTool("search_memory", {
          query: marker,
          scope: "personal",
          mode: "keyword",
          limit: 5,
        }),
      );
      expect(wrongScope.results).toEqual([]);

      // Invalid scope must be rejected by input validation.
      await expect(callTool("search_memory", { query: "x", scope: "work" })).rejects.toThrow();

      if (process.env.BUFFYMIND_STAGING_TEST_HYBRID === "1") {
        expect(hybrid.usedMode).toBe("hybrid");
        expect(hybrid.fallback).toBe(false);
      }
    } finally {
      await callTool("delete_entities", { scope: "project", entityNames: [entityName] });
    }
  });
});
