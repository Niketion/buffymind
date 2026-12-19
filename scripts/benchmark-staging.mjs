#!/usr/bin/env node
// Opt-in retrieval benchmark against a REAL Cloudflare staging deployment.
// It uses ONLY the synthetic dataset in server/tests/eval/benchmark-dataset.json,
// requires an empty dedicated staging database, verifies the staging identity
// explicitly, waits for real vector search availability, and deletes only the
// synthetic entities created by this run (always through try/finally).
//
// Required environment:
//   BUFFYMIND_STAGING_URL          https://<staging-worker>/mcp
//   BUFFYMIND_STAGING_TOKEN        staging MCP_TOKEN (member tools)
//   BUFFYMIND_STAGING_ADMIN_TOKEN  staging MCP_ADMIN_TOKEN (identity/status/sync/cleanup)
//   BUFFYMIND_STAGING_ID           expected staging identity value from /identity
//   BUFFYMIND_RUN_STAGING_BENCHMARK=1
// Optional:
//   BUFFYMIND_STAGING_HOST         exact expected hostname (checked if set)
//   BUFFYMIND_ALLOW_NON_STAGING_HOST=1  allow hostnames without staging/test/dev
//   BUFFYMIND_STAGING_TEST_HYBRID=1     assert hybrid mode is active (AI/Vectorize working)
//   BUFFYMIND_BENCHMARK_TIMEOUT_MS      overall timeout (default 900000)
//   BUFFYMIND_BENCHMARK_QUERY_LIMIT     limit queries per split (smoke runs)
//   BUFFYMIND_BENCHMARK_OBSERVATION_LIMIT limit observations (smoke runs)
// The script refuses hosts that do not look like staging, rejects an optional
// BUFFYMIND_PRODUCTION_HOST match, verifies staging identity through /identity,
// and never prints tokens or memory content.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { recalculateResultsForThreshold } from "./benchmark-calibration.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverVersion = JSON.parse(
  fs.readFileSync(path.join(root, "server/package.json"), "utf8"),
).version;
const dataset = JSON.parse(
  fs.readFileSync(path.join(root, "server/tests/eval/benchmark-dataset.json"), "utf8"),
);

const url = process.env.BUFFYMIND_STAGING_URL;
const token = process.env.BUFFYMIND_STAGING_TOKEN;
const adminToken = process.env.BUFFYMIND_STAGING_ADMIN_TOKEN;
const stagingId = process.env.BUFFYMIND_STAGING_ID;
const runFlag = process.env.BUFFYMIND_RUN_STAGING_BENCHMARK === "1";

function fail(message) {
  console.error("Error: " + message);
  process.exit(1);
}

if (!runFlag) {
  fail("Set BUFFYMIND_RUN_STAGING_BENCHMARK=1 to run the real staging benchmark.");
}
if (!url || !token || !adminToken || !stagingId) {
  fail(
    "Set BUFFYMIND_STAGING_URL, BUFFYMIND_STAGING_TOKEN, BUFFYMIND_STAGING_ADMIN_TOKEN and BUFFYMIND_STAGING_ID.",
  );
}
{
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fail("BUFFYMIND_STAGING_URL is not a valid URL.");
  }
  const hostname = parsed.hostname;
  if (process.env.BUFFYMIND_PRODUCTION_HOST && hostname === process.env.BUFFYMIND_PRODUCTION_HOST) {
    fail("Refusing to run staging benchmark against the production host.");
  }
  if (process.env.BUFFYMIND_STAGING_HOST && process.env.BUFFYMIND_STAGING_HOST !== hostname) {
    fail("BUFFYMIND_STAGING_URL hostname does not match BUFFYMIND_STAGING_HOST.");
  }
  if (
    process.env.BUFFYMIND_ALLOW_NON_STAGING_HOST !== "1" &&
    !/(staging|stage|test|dev)/i.test(hostname)
  ) {
    fail(
      "Hostname does not look like staging (requires staging/stage/test/dev, or set BUFFYMIND_ALLOW_NON_STAGING_HOST=1).",
    );
  }
}

const TOTAL_TIMEOUT_MS = Math.max(
  10_000,
  Number(process.env.BUFFYMIND_BENCHMARK_TIMEOUT_MS || 900_000) || 900_000,
);
const QUERY_LIMIT = Math.max(0, Number(process.env.BUFFYMIND_BENCHMARK_QUERY_LIMIT || 0) || 0);
const OBSERVATION_LIMIT = Math.max(
  0,
  Number(process.env.BUFFYMIND_BENCHMARK_OBSERVATION_LIMIT || 0) || 0,
);
const SMOKE = QUERY_LIMIT > 0 || OBSERVATION_LIMIT > 0;
const DEADLINE = Date.now() + TOTAL_TIMEOUT_MS;

function checkDeadline(label) {
  if (Date.now() > DEADLINE) {
    throw new Error(`Overall benchmark timeout exceeded (${label}).`);
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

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
  checkDeadline(method);
  const body =
    id === undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer " + requestToken,
  };
  const remaining = Math.max(1000, DEADLINE - Date.now());
  const started = performance.now();
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Math.min(30_000, remaining)),
  });
  const text = await res.text();
  const bytes = Buffer.byteLength(text, "utf8");
  if (!res.ok) throw new Error("HTTP " + res.status + ": " + text.slice(0, 200));
  if (id === undefined) return { result: null, elapsedMs: performance.now() - started, bytes };
  const parsed = parseBody(text);
  if (!parsed) throw new Error("Invalid MCP response");
  if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
  return { result: parsed.result, elapsedMs: performance.now() - started, bytes };
}

async function initializeSession(requestToken) {
  await rpc(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "buffymind-benchmark", version: serverVersion },
    },
    1,
    requestToken,
  );
  await rpc("notifications/initialized", {}, undefined, requestToken);
}

async function callTool(name, toolArgs, requestToken) {
  const started = performance.now();
  const response = await rpc("tools/call", { name, arguments: toolArgs }, 2, requestToken);
  const elapsedMs = performance.now() - started;
  const content = Array.isArray(response.result?.content) ? response.result.content : [];
  const textPart = content.find((item) => item && item.type === "text");
  if (response.result?.isError) throw new Error(textPart?.text || "Tool error");
  const text = textPart?.text ?? "";
  return { text, elapsedMs, bytes: Buffer.byteLength(text, "utf8") };
}

async function verifyStagingIdentity() {
  const identityUrl = new URL(url);
  identityUrl.pathname = "/identity";
  identityUrl.search = "";
  let res;
  try {
    res = await fetch(identityUrl, {
      headers: { authorization: "Bearer " + adminToken },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new Error(
      "Staging identity check failed: " + (error instanceof Error ? error.message : String(error)),
    );
  }
  if (!res.ok) {
    throw new Error(`Staging identity endpoint returned HTTP ${res.status}.`);
  }
  const identity = await res.json();
  if (identity?.service !== "buffymind") {
    throw new Error("Staging identity mismatch: unexpected service.");
  }
  if (identity.environment !== "staging" || identity.stagingId !== stagingId) {
    throw new Error("Staging identity mismatch: refusing to run against this environment.");
  }
  return { environment: identity.environment, verified: true };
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

/**
 * Bounded polling with exponential backoff. Completion requires D1 queues to be
 * empty AND the semantic index state to prove vectors are visible/searchable:
 * indexed count matching observations, no incompatible vectors, no pending
 * upserts/deletes/tombstones, no exhausted jobs and no pending visibility.
 */
async function drainIndex(
  // The default visibility window is 180 s; leave margin for polling and clock skew.
  maxWaitMs = Math.min(300_000, Math.max(10_000, DEADLINE - Date.now())),
) {
  const pollDeadline = Math.min(DEADLINE, Date.now() + maxWaitMs);
  let delay = 500;
  let status = await getStatus();
  while (Date.now() < pollDeadline) {
    checkDeadline("drainIndex");
    status = await getStatus();
    const complete =
      status.pendingUpserts === 0 &&
      status.pendingDeletes === 0 &&
      (status.pendingTombstones ?? 0) === 0 &&
      status.exhaustedUpserts === 0 &&
      status.exhaustedDeletes === 0 &&
      status.incompatibleVectors === 0 &&
      status.indexed >= status.observations &&
      (status.pendingVisibility ?? 0) === 0;
    if (complete) return { complete: true, status };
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
          limit: 50,
          ...(status.exhaustedUpserts > 0 || status.exhaustedDeletes > 0 ? { retryExhausted: true } : {}),
        },
        adminToken,
      );
    }
    await sleep(Math.min(delay, Math.max(0, pollDeadline - Date.now())));
    delay = Math.min(5000, Math.round(delay * 1.6));
  }
  return { complete: false, status };
}

async function probeSemanticAvailability(observationsToProbe, entityPrefix) {
  const pollDeadline = Math.min(DEADLINE, Date.now() + 240_000);
  let delay = 3000;
  let lastError = null;
  for (const observation of observationsToProbe) {
    const query = `${entityPrefix} ${observation.entityName} (${observation.entityType}) ${observation.content}`
      .slice(0, 500);
    let matched = false;
    while (Date.now() < pollDeadline) {
      checkDeadline("semantic probe");
      try {
        const { text } = await callTool(
          "search_memory",
          { query, scope: observation.scope, mode: "semantic", limit: 5 },
          token,
        );
        const parsed = JSON.parse(text);
        if ((parsed.results || []).some((item) => item.content === observation.content)) {
          matched = true;
          break;
        }
        lastError = "relevant observation not returned by semantic search";
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await sleep(Math.min(delay, Math.max(0, pollDeadline - Date.now())));
      delay = Math.min(20_000, Math.round(delay * 1.5));
    }
    if (!matched) return { available: false, error: lastError };
  }
  return { available: true };
}

/**
 * Recalculates results for a candidate threshold. Raw keyword candidates are
 * captured at limit 5 (the same inner limit used by hybrid search). Semantic
 * candidates are filtered and compactly re-ranked BEFORE RRF re-fusion,
 * preserving valid keyword candidates and recomputing scores and ordering.
 * Candidate thresholds are limited to values >= deployedMinScore because the
 * deployed Worker filters semantic candidates below its configured minScore.
 */
function summarizeSplit(rawEntries, split, mode, threshold) {
  const subset = rawEntries.filter((entry) => entry.query.split === split);
  const responses = subset.map((entry) => ({
    query: entry.query,
    results: recalculateResultsForThreshold({
      query: entry.query.query,
      keywordResults: entry.keyword.results,
      semanticResults: entry.semantic.results,
      mode,
      threshold: mode === "keyword" ? 0 : threshold,
      rrfK: 60,
      limit: 5,
    }),
  }));
  const latencies = subset.map((entry) => entry[mode].elapsedMs);
  const bytes = subset.map((entry) => entry[mode].bytes);
  return {
    ...computeMetrics(responses),
    performance: {
      samples: subset.length,
      latencyP50Ms: percentile(latencies, 50),
      latencyP95Ms: percentile(latencies, 95),
      latencyP99Ms: percentile(latencies, 99),
      avgResponseBytes: bytes.length > 0 ? bytes.reduce((a, b) => a + b, 0) / bytes.length : 0,
      maxResponseBytes: bytes.length > 0 ? Math.max(...bytes) : 0,
    },
  };
}

function chooseThreshold(candidates) {
  const targetFpr = 0.15;
  const feasible = candidates.filter(
    (candidate) => candidate.hybrid.falsePositiveRate <= targetFpr && candidate.hybrid.scopeViolations === 0,
  );
  let ranked;
  if (feasible.length > 0) {
    ranked = [...feasible].sort((a, b) => {
      if (b.hybrid.ndcgAt5 !== a.hybrid.ndcgAt5) return b.hybrid.ndcgAt5 - a.hybrid.ndcgAt5;
      if (b.hybrid.recallAt5 !== a.hybrid.recallAt5) return b.hybrid.recallAt5 - a.hybrid.recallAt5;
      if (a.hybrid.falsePositiveRate !== b.hybrid.falsePositiveRate) {
        return a.hybrid.falsePositiveRate - b.hybrid.falsePositiveRate;
      }
      return b.threshold - a.threshold;
    });
  } else {
    const bestRecall = Math.max(...candidates.map((candidate) => candidate.hybrid.recallAt5));
    const recallFloor = bestRecall * 0.9;
    const eligible = candidates.filter((candidate) => candidate.hybrid.recallAt5 >= recallFloor);
    ranked = [...eligible].sort((a, b) => {
      if (a.hybrid.falsePositiveRate !== b.hybrid.falsePositiveRate) {
        return a.hybrid.falsePositiveRate - b.hybrid.falsePositiveRate;
      }
      if (b.hybrid.ndcgAt5 !== a.hybrid.ndcgAt5) return b.hybrid.ndcgAt5 - a.hybrid.ndcgAt5;
      if (b.hybrid.recallAt5 !== a.hybrid.recallAt5) return b.hybrid.recallAt5 - a.hybrid.recallAt5;
      return b.threshold - a.threshold;
    });
  }
  return {
    chosen: ranked[0]?.threshold ?? null,
    rule:
      "Among calibration thresholds with hybrid FPR <= 0.15 and zero scope violations, maximize hybrid NDCG@5 then Recall@5 then lower FPR. If none meets the FPR target, among thresholds with recall >= 90% of the best calibration recall choose the lowest FPR (tie: higher NDCG@5, Recall@5, threshold).",
    targetFpr,
    metTarget: feasible.length > 0,
  };
}

const observations = OBSERVATION_LIMIT > 0 ? dataset.observations.slice(0, OBSERVATION_LIMIT) : dataset.observations;
let queries = dataset.queries.filter((query) => {
  if (!SMOKE) return true;
  if (OBSERVATION_LIMIT > 0) {
    if (query.relevant.length === 0) return true;
    const included = new Set(observations.map((item) => item.content));
    return query.relevant.every((content) => included.has(content));
  }
  return true;
});
if (QUERY_LIMIT > 0) {
  const calibration = queries.filter((query) => query.split === "calibration").slice(0, QUERY_LIMIT);
  const evaluation = queries.filter((query) => query.split === "evaluation").slice(0, QUERY_LIMIT);
  queries = [...calibration, ...evaluation];
}

async function main() {
  const report = {
    generatedAt: new Date().toISOString(),
    source: "real-cloudflare-staging",
    calibrationMethod: "semantic threshold applied before RRF re-fusion; valid keyword candidates preserved",
    status: "running",
    complete: false,
    smoke: SMOKE,
    dataset: {
      observations: dataset.observations.length,
      queries: dataset.queries.length,
      calibration: dataset.queries.filter((query) => query.split === "calibration").length,
      evaluation: dataset.queries.filter((query) => query.split === "evaluation").length,
    },
    identity: null,
    model: null,
    dimensions: null,
    schemaVersion: null,
    deployedMinScore: null,
    observations: observations.length,
    queries: queries.length,
    phases: null,
    modes: {},
    thresholdSelection: null,
    cleanup: null,
  };
  let created = [];
  let startedMutations = false;
  let primaryError = null;
  const entityPrefix = `[benchmark ${Date.now()}-${crypto.randomUUID().slice(0, 8)}]`;

  try {
    report.identity = await verifyStagingIdentity();
    await initializeSession(token);
    const initial = await getStatus();
    if (initial.observations !== 0) {
      throw new Error(
        `Staging database is not empty (${initial.observations} observations). Use a dedicated empty staging instance.`,
      );
    }
    if (!initial.semantic.enabled) {
      throw new Error(
        "Semantic search is disabled on staging. Configure AI/VECTORIZE bindings before the real benchmark.",
      );
    }

    const grouped = new Map();
    for (const observation of observations) {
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

    // Phase 1: mutations accepted by D1.
    const started = performance.now();
    startedMutations = true;
    for (const group of grouped.values()) {
      const name = `${entityPrefix} ${group.name}`;
      if (!name.startsWith(entityPrefix)) throw new Error("Unexpected synthetic entity name");
      created.push({ scope: group.scope, name });
      await callTool(
        "create_entities",
        { scope: group.scope, entities: [{ name, entityType: group.entityType, observations: group.observations }] },
        token,
      );
    }
    const mutationAcceptedMs = performance.now() - started;

    // Phase 2: indexing completed and vectors visible to Vectorize.
    const drained = await drainIndex();
    const indexingCompletedMs = performance.now() - started;
    if (!drained.complete) {
      report.status = "incomplete";
      report.complete = false;
      report.phases = {
        mutationAcceptedMs,
        indexingCompletedMs: null,
        searchAvailableMs: null,
      };
      report.incompleteReason = `Indexing incomplete after drain: indexed=${drained.status.indexed}/${drained.status.observations} pendingUpserts=${drained.status.pendingUpserts} pendingDeletes=${drained.status.pendingDeletes} pendingTombstones=${drained.status.pendingTombstones ?? 0} exhaustedUpserts=${drained.status.exhaustedUpserts} pendingVisibility=${drained.status.pendingVisibility}`;
      throw new Error(report.incompleteReason);
    }
    report.status = "indexing_complete";
    report.model = drained.status.model;
    report.dimensions = drained.status.dimensions;
    report.schemaVersion = drained.status.schemaVersion;
    report.deployedMinScore = drained.status.semantic.minScore;

    // Phase 3: real semantic search must return the synthetic observations
    // (first and last) before any quality measurement starts.
    const probeSet = [observations[0], observations[observations.length - 1]];
    const probe = await probeSemanticAvailability(probeSet, entityPrefix);
    const searchAvailableMs = performance.now() - started;
    if (!probe.available) {
      report.status = "incomplete";
      report.complete = false;
      report.phases = {
        mutationAcceptedMs,
        indexingCompletedMs,
        searchAvailableMs: null,
      };
      report.incompleteReason = `Semantic search availability check failed: ${probe.error}`;
      throw new Error(report.incompleteReason);
    }
    report.phases = { mutationAcceptedMs, indexingCompletedMs, searchAvailableMs };

    // Phase 4: measurements, collected once per query per mode.
    const baseThreshold = Number(drained.status.semantic.minScore);
    const measurements = {};
    let hybridActive = true;
    for (const mode of ["keyword", "semantic", "hybrid"]) {
      const entries = [];
      for (const query of queries) {
        const args = { query: query.query, mode, limit: 5 };
        if (query.scope) args.scope = query.scope;
        const { text, elapsedMs, bytes } = await callTool("search_memory", args, token);
        const parsed = JSON.parse(text);
        if (mode === "hybrid" && (parsed.fallback || parsed.usedMode !== "hybrid")) hybridActive = false;
        entries.push({ query, results: parsed.results || [], elapsedMs, bytes });
      }
      measurements[mode] = entries;
    }
    report.hybridActive = hybridActive;
    if (process.env.BUFFYMIND_STAGING_TEST_HYBRID === "1" && !hybridActive) {
      throw new Error("Hybrid mode fell back to keyword: Workers AI or Vectorize is not working on staging.");
    }

    const byId = (entries) => new Map(entries.map((entry) => [entry.query.id, entry]));
    const keywordById = byId(measurements.keyword);
    const semanticById = byId(measurements.semantic);
    const hybridById = byId(measurements.hybrid);
    const rawEntries = queries.map((query) => ({
      query,
      keyword: keywordById.get(query.id),
      semantic: semanticById.get(query.id),
      hybrid: hybridById.get(query.id),
    }));

    // Calibration: select the threshold using the calibration split only.
    // Recalculate semantic filtering, compact semantic ranks, and RRF fusion
    // for every candidate threshold. Thresholds below the deployed minScore
    // cannot be reconstructed from deployed responses.
    const baseThresholds = [
      0.35, 0.45, 0.46, 0.47, 0.48, 0.49, 0.5, 0.51, 0.52, 0.53, 0.54, 0.55, 0.56, 0.57, 0.58,
      0.59, 0.6, 0.65, 0.75,
    ];
    const candidateThresholds = [...new Set([...baseThresholds, baseThreshold])]
      .filter((threshold) => threshold >= baseThreshold)
      .sort((a, b) => a - b);
    const candidates = candidateThresholds.map((threshold) => ({
      threshold,
      semantic: summarizeSplit(rawEntries, "calibration", "semantic", threshold),
      hybrid: summarizeSplit(rawEntries, "calibration", "hybrid", threshold),
    }));
    const selection = chooseThreshold(candidates);
    report.thresholdSelection = {
      ...selection,
      candidateScope: "candidate thresholds >= deployedMinScore",
      deployedMinScore: baseThreshold,
      candidates: candidates.map((candidate) => ({
        threshold: candidate.threshold,
        semantic: candidate.semantic,
        hybrid: candidate.hybrid,
      })),
    };
    const selectedThreshold = selection.chosen ?? baseThreshold;

    // Evaluation and calibration reports at the threshold chosen on calibration.
    for (const mode of ["keyword", "semantic", "hybrid"]) {
      report.modes[mode] = {};
      for (const split of ["calibration", "evaluation"]) {
        report.modes[mode][split] = summarizeSplit(
          rawEntries,
          split,
          mode,
          mode === "keyword" ? 0 : selectedThreshold,
        );
      }
    }
    // Also report the metrics at the deployed threshold for before/after comparisons.
    report.modesAtDeployedThreshold = {};
    for (const mode of ["keyword", "semantic", "hybrid"]) {
      report.modesAtDeployedThreshold[mode] = {};
      for (const split of ["calibration", "evaluation"]) {
        report.modesAtDeployedThreshold[mode][split] = summarizeSplit(
          rawEntries,
          split,
          mode,
          mode === "keyword" ? 0 : baseThreshold,
        );
      }
    }
    report.selectedThreshold = selectedThreshold;
    report.status = "complete";
    report.complete = !SMOKE;

    const scopeViolations = Object.values(report.modes).some((modes) =>
      Object.values(modes).some((metrics) => metrics.scopeViolations > 0),
    );
    if (scopeViolations) {
      throw new Error("Scope violations detected on staging.");
    }
  } catch (error) {
    primaryError = error;
    if (!report.incompleteReason) {
      report.incompleteReason = error instanceof Error ? error.message : String(error);
    }
    if (report.status !== "incomplete") report.status = "failed";
    report.complete = false;
  } finally {
    // Cleanup always runs and only touches names generated by this run.
    const cleanup = { attempted: startedMutations, deletedEntities: 0, errors: [] };
    try {
      if (created.length > 0) {
        for (const item of created) {
          if (!item.name.startsWith(entityPrefix)) {
            throw new Error("Refusing to clean up an entity not created by this run.");
          }
        }
        for (const scope of ["personal", "professional", "project"]) {
          const names = created.filter((item) => item.scope === scope).map((item) => item.name);
          if (names.length === 0) continue;
          await callTool("delete_entities", { scope, entityNames: names }, token);
          cleanup.deletedEntities += names.length;
        }
        created = [];
        const cleanupDeadline = Date.now() + 120_000;
        let delay = 500;
        let finalStatus = await getStatus();
        while (Date.now() < cleanupDeadline) {
          const pending =
            finalStatus.pendingUpserts +
            finalStatus.pendingDeletes +
            (finalStatus.pendingTombstones ?? 0) +
            finalStatus.exhaustedUpserts +
            finalStatus.exhaustedDeletes;
          if (pending === 0 && finalStatus.observations === 0) break;
          if (finalStatus.exhaustedUpserts > 0 || finalStatus.exhaustedDeletes > 0) {
            await callTool("sync_index", { limit: 50, retryExhausted: true }, adminToken).catch((error) => {
              cleanup.errors.push(error instanceof Error ? error.message : String(error));
            });
          } else {
            await callTool("sync_index", { limit: 50 }, adminToken).catch((error) => {
              cleanup.errors.push(error instanceof Error ? error.message : String(error));
            });
          }
          await sleep(Math.min(delay, Math.max(0, cleanupDeadline - Date.now())));
          delay = Math.min(5000, Math.round(delay * 1.5));
          finalStatus = await getStatus();
        }
        cleanup.finalObservations = finalStatus.observations;
        cleanup.finalPendingUpserts = finalStatus.pendingUpserts;
        cleanup.finalPendingDeletes = finalStatus.pendingDeletes;
        cleanup.finalPendingTombstones = finalStatus.pendingTombstones ?? 0;
        cleanup.state = finalStatus.state;
        if (
          finalStatus.observations !== 0 ||
          finalStatus.pendingUpserts !== 0 ||
          finalStatus.pendingDeletes !== 0 ||
          (finalStatus.pendingTombstones ?? 0) !== 0
        ) {
          cleanup.errors.push("Cleanup did not converge to empty queues/observations.");
        }
      }
    } catch (error) {
      cleanup.errors.push(error instanceof Error ? error.message : String(error));
    }
    report.cleanup = cleanup;
  }

  const outIndex = process.argv.indexOf("--json");
  if (outIndex !== -1 && process.argv[outIndex + 1]) {
    fs.writeFileSync(process.argv[outIndex + 1], JSON.stringify(report, null, 2) + "\n");
    console.log("Report written to " + process.argv[outIndex + 1]);
  }

  if (primaryError) {
    console.error("Error: " + (primaryError instanceof Error ? primaryError.message : String(primaryError)));
    process.exit(1);
  }
  if (report.cleanup?.errors?.length) {
    console.error("Cleanup errors: " + report.cleanup.errors.join("; "));
    process.exit(1);
  }

  const selectedThreshold = report.selectedThreshold ?? report.deployedMinScore;
  console.log(
    `Real staging benchmark: model=${report.model} dims=${report.dimensions} deployedThreshold=${report.deployedMinScore} selectedThreshold=${selectedThreshold} smoke=${SMOKE}`,
  );
  console.log(
    `Phases ms: mutationAccepted=${report.phases.mutationAcceptedMs.toFixed(0)} indexingCompleted=${report.phases.indexingCompletedMs.toFixed(0)} searchAvailable=${report.phases.searchAvailableMs.toFixed(0)}`,
  );
  console.log(
    "mode      | split       | P@1   | P@3   | P@5   | R@1   | R@3   | R@5   | MRR   | NDCG@5 | FPR   | scope | latency P50/P95/P99 ms | avg bytes",
  );
  for (const mode of ["keyword", "semantic", "hybrid"]) {
    for (const split of ["calibration", "evaluation"]) {
      const metrics = report.modes[mode]?.[split];
      if (!metrics) continue;
      const perf = metrics.performance;
      console.log(
        `${mode.padEnd(9)} | ${split.padEnd(11)} | ${fmt(metrics.precisionAt1)} | ${fmt(metrics.precisionAt3)} | ${fmt(metrics.precisionAt5)} | ${fmt(metrics.recallAt1)} | ${fmt(metrics.recallAt3)} | ${fmt(metrics.recallAt5)} | ${fmt(metrics.mrr)} | ${fmt(metrics.ndcgAt5)} | ${fmt(metrics.falsePositiveRate)} | ${metrics.scopeViolations}     | ${perf.latencyP50Ms.toFixed(0)}/${perf.latencyP95Ms.toFixed(0)}/${perf.latencyP99Ms.toFixed(0)} | ${perf.avgResponseBytes.toFixed(0)}`,
      );
    }
  }
  console.log(
    `Calibration threshold selected: ${selectedThreshold} (target FPR met: ${report.thresholdSelection?.metTarget})`,
  );
  console.log(
    `Cleanup complete: observations=${report.cleanup?.finalObservations} pendingUpserts=${report.cleanup?.finalPendingUpserts} pendingDeletes=${report.cleanup?.finalPendingDeletes} pendingTombstones=${report.cleanup?.finalPendingTombstones}`,
  );
  if (SMOKE) console.log("Smoke run: not a final benchmark report.");
}

main().catch((error) => {
  console.error("Error: " + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
