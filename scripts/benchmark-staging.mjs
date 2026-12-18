#!/usr/bin/env node
// Opt-in retrieval benchmark against a REAL Cloudflare staging deployment.
// It uses ONLY the synthetic dataset in server/tests/eval/benchmark-dataset.json,
// requires an empty dedicated staging database, and deletes what it creates.
//
// Required environment:
//   BUFFYMIND_STAGING_URL          https://<staging-worker>/mcp
//   BUFFYMIND_STAGING_TOKEN        staging MCP_TOKEN (member tools)
//   BUFFYMIND_STAGING_ADMIN_TOKEN  staging MCP_ADMIN_TOKEN (status/sync/cleanup)
//   BUFFYMIND_RUN_STAGING_BENCHMARK=1
// Optional:
//   BUFFYMIND_ALLOW_NON_STAGING_HOST=1  allow hostnames without staging/test/dev
//   BUFFYMIND_STAGING_TEST_HYBRID=1     assert hybrid mode is active (AI/Vectorize working)
// The script refuses the production host buffymind.<your-subdomain>.workers.dev and never
// prints tokens or memory content.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataset = JSON.parse(
  fs.readFileSync(path.join(root, "server/tests/eval/benchmark-dataset.json"), "utf8"),
);

const url = process.env.BUFFYMIND_STAGING_URL;
const token = process.env.BUFFYMIND_STAGING_TOKEN;
const adminToken = process.env.BUFFYMIND_STAGING_ADMIN_TOKEN;

function fail(message) {
  console.error("Error: " + message);
  process.exit(1);
}

if (process.env.BUFFYMIND_RUN_STAGING_BENCHMARK !== "1") {
  fail("Set BUFFYMIND_RUN_STAGING_BENCHMARK=1 to run the real staging benchmark.");
}
if (!url || !token || !adminToken) {
  fail("Set BUFFYMIND_STAGING_URL, BUFFYMIND_STAGING_TOKEN and BUFFYMIND_STAGING_ADMIN_TOKEN.");
}
{
  let hostname = "";
  try {
    hostname = new URL(url).hostname;
  } catch {
    fail("BUFFYMIND_STAGING_URL is not a valid URL.");
  }
  if (hostname === "buffymind.<your-subdomain>.workers.dev") {
    fail("Refusing to run staging benchmark against the production host.");
  }
  if (
    process.env.BUFFYMIND_ALLOW_NON_STAGING_HOST !== "1" &&
    !/(staging|stage|test|dev)/i.test(hostname)
  ) {
    fail("Hostname does not look like staging (requires staging/stage/test/dev, or set BUFFYMIND_ALLOW_NON_STAGING_HOST=1).");
  }
}

function parseBody(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  let last = null;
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

async function rpc(method, params, id, requestToken) {
  const body = id === undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer " + requestToken,
  };
  const started = performance.now();
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error("HTTP " + res.status + ": " + text.slice(0, 200));
  if (id === undefined) return { result: null, elapsedMs: performance.now() - started, bytes: text.length };
  const parsed = parseBody(text);
  if (!parsed) throw new Error("Invalid MCP response");
  if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
  return { result: parsed.result, elapsedMs: performance.now() - started, bytes: text.length };
}

async function callTool(name, toolArgs, requestToken, measure = false) {
  await rpc(
    "initialize",
    { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "buffymind-benchmark", version: "1.0.0" } },
    1,
    requestToken,
  );
  await rpc("notifications/initialized", {}, undefined, requestToken);
  const started = performance.now();
  const response = await rpc("tools/call", { name, arguments: toolArgs }, 2, requestToken);
  const elapsedMs = performance.now() - started;
  const content = Array.isArray(response.result?.content) ? response.result.content : [];
  const textPart = content.find((item) => item && item.type === "text");
  if (response.result?.isError) throw new Error(textPart?.text || "Tool error");
  const text = textPart?.text ?? "";
  return { text, elapsedMs: measure ? elapsedMs : undefined, bytes: text.length };
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function dcgAt5(flags) {
  let sum = 0;
  for (let i = 0; i < Math.min(5, flags.length); i++) {
    if (flags[i]) sum += 1 / Math.log2(i + 2);
  }
  return sum;
}

function computeMetrics(responses) {
  let p1 = 0, p3 = 0, p5 = 0, r1 = 0, r3 = 0, r5 = 0, mrr = 0, ndcg = 0;
  let answerable = 0, negativeTotal = 0, negativeWithResults = 0, scopeViolations = 0;
  for (const { query, results } of responses) {
    if (query.scope) scopeViolations += results.filter((item) => item.scope !== query.scope).length;
    if (query.relevant.length === 0) {
      negativeTotal++;
      if (results.length > 0) negativeWithResults++;
      continue;
    }
    answerable++;
    const relevant = new Set(query.relevant);
    const top5 = results.slice(0, 5);
    const flags = top5.map((item) => relevant.has(item.content));
    const hits1 = flags.slice(0, 1).filter(Boolean).length;
    const hits3 = flags.slice(0, 3).filter(Boolean).length;
    const hits5 = flags.filter(Boolean).length;
    p1 += hits1;
    p3 += hits3 / 3;
    p5 += hits5 / 5;
    r1 += hits1 / relevant.size;
    r3 += hits3 / relevant.size;
    r5 += hits5 / relevant.size;
    const firstIndex = flags.findIndex(Boolean);
    mrr += firstIndex >= 0 ? 1 / (firstIndex + 1) : 0;
    const ideal = dcgAt5(Array.from({ length: Math.min(relevant.size, 5) }, () => true));
    ndcg += ideal > 0 ? dcgAt5(flags) / ideal : 0;
  }
  const avg = (value, denom) => (denom > 0 ? value / denom : 0);
  return {
    precisionAt1: avg(p1, answerable),
    precisionAt3: avg(p3, answerable),
    precisionAt5: avg(p5, answerable),
    recallAt1: avg(r1, answerable),
    recallAt3: avg(r3, answerable),
    recallAt5: avg(r5, answerable),
    mrr: avg(mrr, answerable),
    ndcgAt5: avg(ndcg, answerable),
    falsePositiveRate: avg(negativeWithResults, negativeTotal),
    scopeViolations,
    answerableQueries: answerable,
    negativeQueries: negativeTotal,
  };
}

const fmt = (value) => value.toFixed(3);

async function getStatus(scope) {
  const { text } = await callTool("index_status", scope ? { scope } : {}, adminToken);
  return JSON.parse(text);
}

async function drainIndex() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const status = await getStatus();
    if (status.pendingUpserts === 0 && status.pendingDeletes === 0) return status;
    await callTool("sync_index", { limit: 50 }, adminToken);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return await getStatus();
}

async function main() {
  const initial = await getStatus();
  if (initial.observations !== 0) {
    fail(
      `Staging database is not empty (${initial.observations} observations). Use a dedicated empty staging instance.`,
    );
  }
  if (!initial.semantic.enabled) {
    fail("Semantic search is disabled on staging. Configure AI/VECTORIZE bindings before the real benchmark.");
  }

  const grouped = new Map();
  for (const observation of dataset.observations) {
    const key = `${observation.scope}\u0000${observation.entityName}\u0000${observation.entityType}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        scope: observation.scope,
        name: observation.entityName,
        entityType: observation.entityType,
        observations: [],
      });
    }
    grouped.get(key).observations.push(observation.content);
  }
  const entityPrefix = `[benchmark ${Date.now()}]`;
  const created = [];
  const indexStart = performance.now();
  for (const group of grouped.values()) {
    const name = `${entityPrefix} ${group.name}`;
    created.push({ scope: group.scope, name });
    await callTool(
      "create_entities",
      { scope: group.scope, entities: [{ name, entityType: group.entityType, observations: group.observations }] },
      token,
    );
  }
  const status = await drainIndex();
  const indexLagSeconds = (performance.now() - indexStart) / 1000;
  if (status.indexed < dataset.observations.length) {
    console.warn(
      `Warning: indexed ${status.indexed}/${dataset.observations.length} after drain; semantic metrics may be affected.`,
    );
  }

  const report = {
    generatedAt: new Date().toISOString(),
    model: status.model,
    dimensions: status.dimensions,
    schemaVersion: status.schemaVersion,
    semanticMinScore: status.semantic.minScore,
    observations: dataset.observations.length,
    queries: dataset.queries.length,
    indexLagSeconds,
    modes: {},
  };

  console.log(
    `Real staging benchmark: model=${status.model} dims=${status.dimensions} threshold=${status.semantic.minScore} indexLag=${indexLagSeconds.toFixed(1)}s`,
  );
  console.log("mode      | split       | P@1   | P@3   | P@5   | R@1   | R@3   | R@5   | MRR   | NDCG@5 | FPR   | scope | latency P50/P95/P99 ms | avg bytes");

  let hybridActive = true;
  for (const mode of ["keyword", "semantic", "hybrid"]) {
    const responsesAll = [];
    const latencies = [];
    const bytes = [];
    for (const query of dataset.queries) {
      const args = { query: query.query, mode, limit: 5 };
      if (query.scope) args.scope = query.scope;
      const { text, elapsedMs, bytes: responseBytes } = await callTool("search_memory", args, token, true);
      const parsed = JSON.parse(text);
      if (mode === "hybrid" && (parsed.fallback || parsed.usedMode !== "hybrid")) hybridActive = false;
      responsesAll.push({ query, results: parsed.results || [] });
      latencies.push(elapsedMs);
      bytes.push(responseBytes);
    }
    report.modes[mode] = {};
    for (const split of ["calibration", "evaluation"]) {
      const metrics = computeMetrics(responsesAll.filter((entry) => entry.query.split === split));
      report.modes[mode][split] = metrics;
      const p50 = percentile(latencies, 50);
      const p95 = percentile(latencies, 95);
      const p99 = percentile(latencies, 99);
      const avgBytes = bytes.reduce((a, b) => a + b, 0) / Math.max(1, bytes.length);
      console.log(
        `${mode.padEnd(9)} | ${split.padEnd(11)} | ${fmt(metrics.precisionAt1)} | ${fmt(metrics.precisionAt3)} | ${fmt(metrics.precisionAt5)} | ${fmt(metrics.recallAt1)} | ${fmt(metrics.recallAt3)} | ${fmt(metrics.recallAt5)} | ${fmt(metrics.mrr)} | ${fmt(metrics.ndcgAt5)} | ${fmt(metrics.falsePositiveRate)} | ${metrics.scopeViolations}     | ${p50.toFixed(0)}/${p95.toFixed(0)}/${p99.toFixed(0)} | ${avgBytes.toFixed(0)}`,
      );
    }
  }
  report.hybridActive = hybridActive;
  if (process.env.BUFFYMIND_STAGING_TEST_HYBRID === "1" && !hybridActive) {
    fail("Hybrid mode fell back to keyword: Workers AI or Vectorize is not working on staging.");
  }
  if (Object.values(report.modes).some((modes) => Object.values(modes).some((m) => m.scopeViolations > 0))) {
    fail("Scope violations detected on staging.");
  }

  const outIndex = process.argv.indexOf("--json");
  if (outIndex !== -1 && process.argv[outIndex + 1]) {
    fs.writeFileSync(process.argv[outIndex + 1], JSON.stringify(report, null, 2) + "\n");
    console.log("Report written to " + process.argv[outIndex + 1]);
  }

  // Cleanup: remove only entities created by this run (synthetic dataset only).
  for (const scope of ["personal", "professional", "project"]) {
    const names = created.filter((item) => item.scope === scope).map((item) => item.name);
    if (names.length > 0) {
      await callTool("delete_entities", { scope, entityNames: names }, token);
    }
  }
  await callTool("sync_index", { limit: 50 }, adminToken);
  const finalStatus = await getStatus();
  console.log(
    `Cleanup complete: observations=${finalStatus.observations} pendingUpserts=${finalStatus.pendingUpserts} pendingDeletes=${finalStatus.pendingDeletes}`,
  );
}

main().catch((error) => {
  console.error("Error: " + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
