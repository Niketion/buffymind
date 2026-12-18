import { describe, expect, it } from "vitest";
import { createEntities, createRelations, importJsonl, readGraph, toJsonl } from "../src/db";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

describe("disaster recovery: JSONL backup and restore with FTS5 and vectors", () => {
  it("exports every scope, restores into an empty database and rebuilds FTS5 and vectors without loss or duplicates", async () => {
    const sourceDb = new TestD1();
    const source = sourceDb.asD1();
    await createEntities(source, "personal", [
      { name: "Profilo utente", entityType: "person", observations: ["Vive a Milano.", "Preferisce risposte brevi."] },
    ]);
    await createEntities(source, "professional", [
      { name: "Carriera", entityType: "role", observations: ["Lavora come backend developer con Python."] },
    ]);
    await createEntities(source, "project", [
      { name: "BuffyMind", entityType: "project", observations: ["Usa PostgreSQL per i test locali."] },
      { name: "Vectorize", entityType: "technology", observations: ["Indice vettoriale per la ricerca semantica."] },
    ]);
    await createRelations(source, "project", [
      { from: "BuffyMind", to: "Vectorize", relationType: "uses" },
    ]);
    await createRelations(source, "personal", [
      { from: "Profilo utente", to: "Profilo utente", relationType: "self_note" },
    ]);

    // Export every scope as independent JSONL backups.
    const backups = new Map<"personal" | "professional" | "project", string>();
    for (const scope of ["personal", "professional", "project"] as const) {
      const jsonl = toJsonl(await readGraph(source, scope));
      expect(jsonl).not.toContain('"scope"');
      expect(jsonl).not.toContain("vector");
      expect(jsonl).not.toContain("observationId");
      backups.set(scope, jsonl);
    }

    // Restore into a fresh, empty database with only the migrations applied.
    const restoredDb = new TestD1();
    const restored = restoredDb.asD1();
    for (const [scope, jsonl] of backups) {
      const result = await importJsonl(restored, scope, jsonl, "replace");
      expect(result.skippedLines).toBe(0);
    }

    for (const scope of ["personal", "professional", "project"] as const) {
      expect(await readGraph(restored, scope)).toEqual(await readGraph(source, scope));
    }
    // FTS5 triggers were kept by the restore: keyword search works without a rebuild.
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const deps: SearchDependencies = {
      db: restored,
      semanticEnabled: true,
      embeddingProvider: provider,
      vectorIndex: vector,
      minScore: 0.2,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };
    const keyword = await searchMemory(deps, {
      query: "PostgreSQL",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(keyword.results[0]?.content).toContain("PostgreSQL");

    // Vector index is rebuilt from the restored observations.
    const summary = await processVectorSync({
      db: restored,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      upsertLimit: 50,
    });
    expect(summary.upserts).toBe(5);
    expect(summary.pendingUpserts).toBe(0);
    expect(vector.countVectors()).toBe(5);
    const semantic = await searchMemory(deps, {
      query: "dove vive l'utente?",
      scope: "personal",
      mode: "semantic",
      limit: 5,
    });
    expect(semantic.results[0]?.content).toContain("Milano");

    // Re-importing the same backups in merge mode creates no duplicates.
    for (const [scope, jsonl] of backups) {
      await importJsonl(restored, scope, jsonl, "merge");
    }
    for (const scope of ["personal", "professional", "project"] as const) {
      expect(await readGraph(restored, scope)).toEqual(await readGraph(source, scope));
    }
    expect(restoredDb.query("SELECT COUNT(*) AS n FROM observations")[0]).toEqual({ n: 5 });
    expect(restoredDb.query("SELECT COUNT(*) AS n FROM relations")[0]).toEqual({ n: 2 });
    expect(restoredDb.query("SELECT COUNT(*) AS n FROM observations_fts")[0]).toEqual({ n: 5 });

    // Core graph tables and the JSONL contract are unchanged by hardening migrations.
    const tables = restoredDb
      .query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .map((row) => row.name);
    for (const table of ["entities", "observations", "relations", "observations_fts", "observation_vectors", "vector_outbox", "vector_delete_queue", "index_meta"]) {
      expect(tables).toContain(table);
    }
    sourceDb.close();
    restoredDb.close();
  });
});
