#!/usr/bin/env node
// BuffyMind CLI: export, import, search and index maintenance via the MCP Streamable HTTP endpoint.
// Required environment variables:
//   BUFFYMIND_MCP_URL          Full URL, for example https://<worker>/mcp
//   BUFFYMIND_MCP_TOKEN        Bearer token (MCP_TOKEN secret) for ordinary memory tools
//   BUFFYMIND_MCP_ADMIN_TOKEN  Bearer token (MCP_ADMIN_TOKEN secret) for index maintenance commands
// The CLI never prints tokens.

import fs from "node:fs";
import path from "node:path";

const url = process.env.BUFFYMIND_MCP_URL;
const token = process.env.BUFFYMIND_MCP_TOKEN;
const adminToken = process.env.BUFFYMIND_MCP_ADMIN_TOKEN;

function usage() {
  console.error(
    "Usage:\n" +
      "  node scripts/buffymind.mjs export <scope> [file]\n" +
      "  node scripts/buffymind.mjs export-all <directory>\n" +
      "  node scripts/buffymind.mjs import <scope> <file> [--replace]\n" +
      "  node scripts/buffymind.mjs search <query> [scope]\n" +
      "  node scripts/buffymind.mjs search-memory <query> [--scope <scope>] [--mode keyword|semantic|hybrid] [--limit <n>]\n" +
      "  node scripts/buffymind.mjs index-status [--scope <scope>]        (admin token required)\n" +
      "  node scripts/buffymind.mjs sync-index [--scope <scope>] [--limit <n>] [--rebuild] [--retry-exhausted]  (admin token required)\n" +
      "\nScope: personal | professional | project\n" +
      "Environment variables: BUFFYMIND_MCP_URL, BUFFYMIND_MCP_TOKEN, BUFFYMIND_MCP_ADMIN_TOKEN (maintenance only)",
  );
}

if (!url || !token) {
  console.error("Error: set BUFFYMIND_MCP_URL and BUFFYMIND_MCP_TOKEN.");
  process.exit(1);
}

const scopes = ["personal", "professional", "project"];
const scopeSet = new Set(scopes);
const modes = new Set(["keyword", "semantic", "hybrid"]);
const args = process.argv.slice(2);
const command = args[0];

function fail(message) {
  console.error("Error: " + message);
  process.exit(1);
}

function flagValue(name) {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) fail("Missing value for " + name);
  return value;
}

function requireAdminToken() {
  if (!adminToken) {
    fail("This command is administrative. Set BUFFYMIND_MCP_ADMIN_TOKEN (the worker MCP_ADMIN_TOKEN secret).");
  }
  return adminToken;
}

function parseResponseBody(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  // Look for SSE data lines containing the JSON-RPC message.
  let last = null;
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      last = JSON.parse(data);
      if (last && last.id !== undefined) return last;
    } catch {
      // Ignore non-JSON lines.
    }
  }
  return last;
}

async function rpc(method, params, id, requestToken = token) {
  const body = id === undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + requestToken,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });
  const responseText = await res.text();
  if (!res.ok) throw new Error("HTTP " + res.status + ": " + responseText.slice(0, 300));
  if (id === undefined) return null;
  const parsed = parseResponseBody(responseText);
  if (!parsed) throw new Error("Empty or invalid MCP response");
  if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
  return parsed.result;
}

async function callTool(name, toolArgs, requestToken = token) {
  // Initialize and notify for compatibility with the 2025 MCP protocol.
  await rpc(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "buffymind-cli", version: "1.2.0" },
    },
    1,
    requestToken,
  );
  await rpc("notifications/initialized", {}, undefined, requestToken);
  const result = await rpc("tools/call", { name, arguments: toolArgs }, 2, requestToken);
  const content = Array.isArray(result?.content) ? result.content : [];
  const textPart = content.find((item) => item && item.type === "text");
  if (result?.isError) throw new Error(textPart?.text || "Tool error");
  return textPart?.text ?? "";
}

async function exportScope(scope, outFile) {
  const text = await callTool("export_memory", { scope });
  if (outFile) {
    fs.writeFileSync(outFile, text.endsWith("\n") ? text : text + (text ? "\n" : ""), "utf8");
    console.log("Exported " + text.split(/\r?\n/).filter(Boolean).length + " lines to " + outFile);
  } else {
    process.stdout.write(text + (text.endsWith("\n") || !text ? "" : "\n"));
  }
}

async function main() {
  if (!command || command === "--help" || command === "-h") {
    usage();
    process.exit(command ? 0 : 1);
  }

  if (command === "export") {
    const scope = args[1];
    if (!scopeSet.has(scope)) fail("Invalid scope. Use personal, professional, or project.");
    await exportScope(scope, args[2]);
    return;
  }

  if (command === "export-all") {
    const directory = args[1];
    if (!directory) fail("Specify an output directory.");
    fs.mkdirSync(directory, { recursive: true });
    for (const scope of scopes) {
      await exportScope(scope, path.join(directory, `backup-${scope}.jsonl`));
    }
    return;
  }

  if (command === "import") {
    const scope = args[1];
    if (!scopeSet.has(scope)) fail("Invalid scope. Use personal, professional, or project.");
    const file = args[2];
    if (!file) fail("Specify the JSONL file to import.");
    if (!fs.existsSync(file)) fail("File not found: " + file);
    const replace = args.includes("--replace");
    const jsonl = fs.readFileSync(file, "utf8");
    const text = await callTool("import_memory", {
      scope,
      jsonl,
      mode: replace ? "replace" : "merge",
    });
    console.log(text);
    return;
  }

  if (command === "search") {
    const query = args[1];
    if (!query) fail("Specify a search query.");
    const scope = args[2];
    if (scope !== undefined && !scopeSet.has(scope)) fail("Invalid scope.");
    const toolArgs = scope ? { query, scope } : { query };
    console.log(await callTool("search_nodes", toolArgs));
    return;
  }

  if (command === "search-memory") {
    const query = args[1];
    if (!query || query.startsWith("--")) fail("Specify a search query.");
    const toolArgs = { query };
    const scope = flagValue("--scope");
    if (scope !== undefined) {
      if (!scopeSet.has(scope)) fail("Invalid scope.");
      toolArgs.scope = scope;
    }
    const mode = flagValue("--mode");
    if (mode !== undefined) {
      if (!modes.has(mode)) fail("Invalid mode. Use keyword, semantic, or hybrid.");
      toolArgs.mode = mode;
    }
    const limitRaw = flagValue("--limit");
    if (limitRaw !== undefined) {
      const limit = Number.parseInt(limitRaw, 10);
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) fail("Limit must be an integer between 1 and 20.");
      toolArgs.limit = limit;
    }
    console.log(await callTool("search_memory", toolArgs));
    return;
  }

  if (command === "index-status") {
    const requestToken = requireAdminToken();
    const scope = flagValue("--scope");
    if (scope !== undefined && !scopeSet.has(scope)) fail("Invalid scope.");
    const toolArgs = scope !== undefined ? { scope } : {};
    console.log(await callTool("index_status", toolArgs, requestToken));
    return;
  }

  if (command === "sync-index") {
    const requestToken = requireAdminToken();
    const toolArgs = {};
    const scope = flagValue("--scope");
    if (scope !== undefined) {
      if (!scopeSet.has(scope)) fail("Invalid scope.");
      toolArgs.scope = scope;
    }
    const limitRaw = flagValue("--limit");
    if (limitRaw !== undefined) {
      const limit = Number.parseInt(limitRaw, 10);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) fail("Limit must be an integer between 1 and 50.");
      toolArgs.limit = limit;
    }
    if (args.includes("--rebuild")) toolArgs.rebuild = true;
    if (args.includes("--retry-exhausted")) toolArgs.retryExhausted = true;
    console.log(await callTool("sync_index", toolArgs, requestToken));
    return;
  }

  usage();
  process.exit(1);
}

main().catch((error) => {
  console.error("Error: " + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
