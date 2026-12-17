#!/usr/bin/env node
// BuffyMind CLI: export, import e ricerca tramite l'endpoint MCP Streamable HTTP.
// Variabili d'ambiente richieste:
//   BUFFYMIND_MCP_URL   URL completo, per esempio https://<worker>/mcp
//   BUFFYMIND_MCP_TOKEN token Bearer (secret MCP_TOKEN)
// Il token non viene mai stampato.

import fs from "node:fs";

const url = process.env.BUFFYMIND_MCP_URL;
const token = process.env.BUFFYMIND_MCP_TOKEN;

function usage() {
  console.error(
    "Uso:\n" +
      "  node scripts/buffymind.mjs export <scope> [file]\n" +
      "  node scripts/buffymind.mjs import <scope> <file> [--replace]\n" +
      "  node scripts/buffymind.mjs search <query> [scope]\n" +
      "\nScope: personal | professional | project\n" +
      "Variabili: BUFFYMIND_MCP_URL, BUFFYMIND_MCP_TOKEN",
  );
}

if (!url || !token) {
  console.error("Errore: imposta BUFFYMIND_MCP_URL e BUFFYMIND_MCP_TOKEN.");
  process.exit(1);
}

const scopes = new Set(["personal", "professional", "project"]);
const args = process.argv.slice(2);
const command = args[0];

function fail(message) {
  console.error("Errore: " + message);
  process.exit(1);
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
  // Risposte SSE: cerca le righe data: con il messaggio JSON-RPC.
  let last = null;
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      last = JSON.parse(data);
      if (last && last.id !== undefined) return last;
    } catch {
      // ignora righe non JSON
    }
  }
  return last;
}

async function rpc(method, params, id) {
  const body = id === undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error("HTTP " + res.status + ": " + text.slice(0, 300));
  if (id === undefined) return null;
  const parsed = parseResponseBody(text);
  if (!parsed) throw new Error("Risposta MCP vuota o non valida");
  if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
  return parsed.result;
}

async function callTool(name, toolArgs) {
  // Initialize + initialized notification per compatibilita con client MCP 2025.
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "buffymind-cli", version: "1.0.0" },
  }, 1);
  await rpc("notifications/initialized", {}, undefined);
  const result = await rpc("tools/call", { name, arguments: toolArgs }, 2);
  const content = Array.isArray(result?.content) ? result.content : [];
  const textPart = content.find((item) => item && item.type === "text");
  if (result?.isError) throw new Error(textPart?.text || "Tool error");
  return textPart?.text ?? "";
}

async function main() {
  if (!command || command === "--help" || command === "-h") {
    usage();
    process.exit(command ? 0 : 1);
  }

  if (command === "export") {
    const scope = args[1];
    if (!scopes.has(scope)) fail("scope non valido. Usa personal, professional o project.");
    const outFile = args[2];
    const text = await callTool("export_memory", { scope });
    if (outFile) {
      fs.writeFileSync(outFile, text.endsWith("\n") ? text : text + (text ? "\n" : ""), "utf8");
      console.log("Esportate " + text.split(/\r?\n/).filter(Boolean).length + " righe in " + outFile);
    } else {
      process.stdout.write(text + (text.endsWith("\n") || !text ? "" : "\n"));
    }
    return;
  }

  if (command === "import") {
    const scope = args[1];
    if (!scopes.has(scope)) fail("scope non valido. Usa personal, professional o project.");
    const file = args[2];
    if (!file) fail("specifica il file JSONL da importare.");
    if (!fs.existsSync(file)) fail("file non trovato: " + file);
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
    if (!query) fail("specifica la query di ricerca.");
    const scope = args[2];
    if (scope !== undefined && !scopes.has(scope)) fail("scope non valido.");
    const toolArgs = scope ? { query, scope } : { query };
    console.log(await callTool("search_nodes", toolArgs));
    return;
  }

  usage();
  process.exit(1);
}

main().catch((error) => {
  console.error("Errore: " + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
