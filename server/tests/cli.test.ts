import { describe, expect, it, afterEach } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/buffymind.mjs");

interface RecordedCall {
  authorization: string;
  method: string;
  tool?: string;
  args?: Record<string, unknown>;
}

async function startFakeMcpServer(handler: (call: RecordedCall) => string) {
  const calls: RecordedCall[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const parsed = JSON.parse(body || "{}");
      const call: RecordedCall = {
        authorization: String(req.headers.authorization ?? ""),
        method: parsed.method,
      };
      if (parsed.method === "notifications/initialized") {
        res.writeHead(202);
        res.end();
        return;
      }
      if (parsed.method === "initialize") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: { protocolVersion: "2025-06-18" } }));
        return;
      }
      if (parsed.method === "tools/call") {
        call.tool = parsed.params?.name;
        call.args = parsed.params?.arguments;
        calls.push(call);
        const content = handler(call);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: parsed.id,
            result: { content: [{ type: "text", text: content }], isError: false },
          }),
        );
        return;
      }
      calls.push(call);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: {} }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server address unavailable");
  const url = `http://127.0.0.1:${address.port}/mcp`;
  return {
    url,
    calls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function runCli(args: string[], env: Record<string, string>) {
  return await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

const servers: { close: () => Promise<void> }[] = [];
const tempDirs: string[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.close();
  while (tempDirs.length > 0) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("BuffyMind CLI", () => {
  it("uses the member token for search-memory and never prints tokens", async () => {
    const server = await startFakeMcpServer(() => JSON.stringify({ usedMode: "keyword", results: [] }));
    servers.push(server);
    const result = await runCli(["search-memory", "PostgreSQL", "--scope", "project", "--mode", "keyword", "--limit", "3"], {
      BUFFYMIND_MCP_URL: server.url,
      BUFFYMIND_MCP_TOKEN: "member-token-value",
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('"usedMode":"keyword"');
    expect(result.stdout).not.toContain("member-token-value");
    expect(result.stderr).not.toContain("member-token-value");
    const searchCall = server.calls.find((call) => call.tool === "search_memory");
    expect(searchCall?.authorization).toBe("Bearer member-token-value");
    expect(searchCall?.args).toEqual({ query: "PostgreSQL", scope: "project", mode: "keyword", limit: 3 });
  });

  it("requires the admin token for maintenance commands and uses it as Bearer", async () => {
    const server = await startFakeMcpServer(() => JSON.stringify({ state: "ready" }));
    servers.push(server);
    const baseEnv = {
      BUFFYMIND_MCP_URL: server.url,
      BUFFYMIND_MCP_TOKEN: "member-token-value",
    };
    const denied = await runCli(["index-status"], baseEnv);
    expect(denied.code).toBe(1);
    expect(denied.stderr).toContain("BUFFYMIND_MCP_ADMIN_TOKEN");
    expect(server.calls).toHaveLength(0);

    const allowed = await runCli(["sync-index", "--scope", "project", "--limit", "20", "--rebuild", "--retry-exhausted"], {
      ...baseEnv,
      BUFFYMIND_MCP_ADMIN_TOKEN: "admin-token-value",
    });
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toContain('"state":"ready"');
    expect(allowed.stdout).not.toContain("admin-token-value");
    const syncCall = server.calls.find((call) => call.tool === "sync_index");
    expect(syncCall?.authorization).toBe("Bearer admin-token-value");
    expect(syncCall?.args).toEqual({
      scope: "project",
      limit: 20,
      rebuild: true,
      retryExhausted: true,
    });
  });

  it("exports all scopes into one directory and validates arguments", async () => {
    const server = await startFakeMcpServer((call) => {
      const scope = call.args?.scope as string;
      return `{"type":"entity","name":"Entity-${scope}","entityType":"note","observations":["Synthetic ${scope}"]}`;
    });
    servers.push(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buffymind-cli-"));
    tempDirs.push(dir);
    const env = {
      BUFFYMIND_MCP_URL: server.url,
      BUFFYMIND_MCP_TOKEN: "member-token-value",
    };
    const result = await runCli(["export-all", dir], env);
    expect(result.code).toBe(0);
    for (const scope of ["personal", "professional", "project"]) {
      const content = fs.readFileSync(path.join(dir, `backup-${scope}.jsonl`), "utf8");
      expect(content).toContain(`Entity-${scope}`);
      expect(content.endsWith("\n")).toBe(true);
    }
    expect(server.calls.filter((call) => call.tool === "export_memory")).toHaveLength(3);

    const invalidScope = await runCli(["export", "work"], env);
    expect(invalidScope.code).toBe(1);
    expect(invalidScope.stderr).toContain("Invalid scope");

    const missingToken = await runCli(["--help"], { BUFFYMIND_MCP_URL: server.url, BUFFYMIND_MCP_TOKEN: "" });
    expect(missingToken.code).toBe(1);
    expect(missingToken.stderr).toContain("set BUFFYMIND_MCP_URL and BUFFYMIND_MCP_TOKEN");
  });
});
