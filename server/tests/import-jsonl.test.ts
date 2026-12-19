import { describe, expect, it } from "vitest";
import {
  createEntities,
  createRelations,
  importJsonl,
  ImportValidationError,
  readGraph,
} from "../src/db";
import { processVectorSync } from "../src/indexing/sync";
import { searchMemory, type SearchDependencies } from "../src/search/hybrid";
import { TestD1 } from "./helpers/d1";
import { FakeEmbeddingProvider } from "./helpers/fakeEmbeddingProvider";
import { FakeVectorIndex } from "./helpers/fakeVectorIndex";

function entityLine(name: string, entityType = "note", observations: string[] = []): string {
  return JSON.stringify({ type: "entity", name, entityType, observations });
}

function relationLine(from: string, to: string, relationType = "relates"): string {
  return JSON.stringify({ type: "relation", from, to, relationType });
}

function keywordDeps(db: D1Database): SearchDependencies {
  return {
    db,
    semanticEnabled: false,
    embeddingProvider: null,
    vectorIndex: null,
    minScore: 0.5,
    vectorizeTimeoutMs: 1000,
    rrfK: 60,
  };
}

async function validationMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    throw new Error("Expected importJsonl to reject");
  } catch (error) {
    expect(error).toBeInstanceOf(ImportValidationError);
    return (error as Error).message;
  }
}

describe("JSONL import validation and atomic replacement", () => {
  it("rejects empty and whitespace-only replace payloads without changing memory or indexes", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    await createEntities(db, "personal", [
      { name: "Personal", entityType: "note", observations: ["Old personal memory"] },
    ]);
    const projectBefore = await readGraph(db, "project");
    const personalBefore = await readGraph(db, "personal");

    for (const payload of ["", "   ", " \n\t\r\n  \n"]) {
      const message = await validationMessage(importJsonl(db, "project", payload, "replace"));
      expect(message).toMatch(/empty JSONL payload/i);
      expect(await readGraph(db, "project")).toEqual(projectBefore);
      expect(await readGraph(db, "personal")).toEqual(personalBefore);
    }

    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_delete_queue")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")).toEqual([{ n: 2 }]);
    const keyword = await searchMemory(keywordDeps(db), {
      query: "Old project memory",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(keyword.results).toHaveLength(1);

    // Merge mode keeps its existing empty-input no-op behavior.
    await expect(importJsonl(db, "project", " \n\t", "merge")).resolves.toEqual({
      entities: 0,
      observations: 0,
      relations: 0,
      skippedLines: 0,
    });
    expect(await readGraph(db, "project")).toEqual(projectBefore);
    testDb.close();
  });

  it("rejects completely or partially invalid replace payloads before any mutation", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    const before = await readGraph(db, "project");

    const completelyInvalid = ["not json", '{"type":"unknown"}', "[]"].join("\n");
    const completelyInvalidMessage = await validationMessage(
      importJsonl(db, "project", completelyInvalid, "replace"),
    );
    expect(completelyInvalidMessage).toMatch(/line 1: invalid JSON/i);
    expect(completelyInvalidMessage).toMatch(/line 2: invalid record/i);
    expect(completelyInvalidMessage).toMatch(/line 3: invalid record/i);
    expect(await readGraph(db, "project")).toEqual(before);

    const partiallyInvalid = [entityLine("Valid", "note", ["Valid memory"]), "not json"].join("\n");
    const partiallyInvalidMessage = await validationMessage(
      importJsonl(db, "project", partiallyInvalid, "replace"),
    );
    expect(partiallyInvalidMessage).toMatch(/line 2: invalid JSON/i);
    expect(partiallyInvalidMessage).not.toMatch(/line 1:/i);
    expect(await readGraph(db, "project")).toEqual(before);
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_delete_queue")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")).toEqual([{ n: 1 }]);
    testDb.close();
  });

  it("rejects invalid entities, observations, relations, and oversized fields with line details", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    const before = await readGraph(db, "project");

    const cases: { payload: string; pattern: RegExp }[] = [
      {
        payload: JSON.stringify({ type: "entity", entityType: "note" }),
        pattern: /name must be a string/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "   ", entityType: "note" }),
        pattern: /name must not be empty/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "x".repeat(201), entityType: "note" }),
        pattern: /name must be at most 200/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "Valid", entityType: 42 }),
        pattern: /entityType must be a string/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "Valid", entityType: "x".repeat(101) }),
        pattern: /entityType must be at most 100/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "Valid", observations: "not-an-array" }),
        pattern: /observations must be an array/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "Valid", observations: ["ok", 123] }),
        pattern: /observations\.1.*observation must be a string/i,
      },
      {
        payload: JSON.stringify({ type: "entity", name: "Valid", observations: ["x".repeat(8001)] }),
        pattern: /observations\.0.*at most 8000/i,
      },
      {
        payload: JSON.stringify({ type: "relation", from: "A", to: "B" }),
        pattern: /relationType must be a string/i,
      },
      {
        payload: JSON.stringify({ type: "relation", from: "   ", to: "B", relationType: "uses" }),
        pattern: /from must not be empty/i,
      },
      {
        payload: JSON.stringify({ type: "relation", from: "A", to: 99, relationType: "uses" }),
        pattern: /to must be a string/i,
      },
      {
        payload: JSON.stringify({
          type: "relation",
          from: "A",
          to: "B",
          relationType: "x".repeat(101),
        }),
        pattern: /relationType must be at most 100/i,
      },
    ];

    for (const testCase of cases) {
      const message = await validationMessage(importJsonl(db, "project", testCase.payload, "replace"));
      expect(message).toMatch(/line 1:/i);
      expect(message).toMatch(testCase.pattern);
      expect(await readGraph(db, "project")).toEqual(before);
    }
    testDb.close();
  });

  it("rejects dangling relations in replace mode and leaves existing memory intact", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    await createEntities(db, "personal", [
      { name: "Outsider", entityType: "note", observations: ["Other scope memory"] },
    ]);
    const projectBefore = await readGraph(db, "project");
    const personalBefore = await readGraph(db, "personal");

    const payload = [
      entityLine("Alpha", "note", ["Alpha memory"]),
      relationLine("Alpha", "Ghost", "uses"),
      relationLine("Ghost", "Alpha", "usedBy"),
      relationLine("Alpha", "Outsider", "crossScope"),
    ].join("\n");
    const message = await validationMessage(importJsonl(db, "project", payload, "replace"));
    expect(message).toMatch(/line 2: dangling relation "Alpha" -> "Ghost" \(missing "Ghost"\)/i);
    expect(message).toMatch(/line 3: dangling relation "Ghost" -> "Alpha" \(missing "Ghost"\)/i);
    expect(message).toMatch(/line 4: dangling relation "Alpha" -> "Outsider" \(missing "Outsider"\)/i);
    expect(await readGraph(db, "project")).toEqual(projectBefore);
    expect(await readGraph(db, "personal")).toEqual(personalBefore);
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_delete_queue")[0]).toEqual({ n: 0 });
    testDb.close();
  });

  it("replaces a scope atomically while preserving other scopes", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    await createRelations(db, "project", [
      { from: "Existing", to: "Existing", relationType: "self" },
    ]);
    await createEntities(db, "personal", [
      { name: "Personal", entityType: "note", observations: ["Old personal memory"] },
    ]);
    await createEntities(db, "professional", [
      { name: "Work", entityType: "note", observations: ["Old professional memory"] },
    ]);
    const personalBefore = await readGraph(db, "personal");
    const professionalBefore = await readGraph(db, "professional");

    const replacement = [
      entityLine("Alpha", "technology", ["Alpha memory"]),
      entityLine("Beta", "concept", ["Beta memory"]),
      relationLine("Alpha", "Beta", "relates"),
    ].join("\n");
    const result = await importJsonl(db, "project", replacement, "replace");
    expect(result).toEqual({ entities: 2, observations: 2, relations: 1, skippedLines: 0 });

    const project = await readGraph(db, "project");
    expect(project.entities).toEqual([
      { name: "Alpha", entityType: "technology", observations: ["Alpha memory"], scope: "project" },
      { name: "Beta", entityType: "concept", observations: ["Beta memory"], scope: "project" },
    ]);
    expect(project.relations).toEqual([
      { from: "Alpha", to: "Beta", relationType: "relates", scope: "project" },
    ]);
    expect(await readGraph(db, "personal")).toEqual(personalBefore);
    expect(await readGraph(db, "professional")).toEqual(professionalBefore);

    const oldKeyword = await searchMemory(keywordDeps(db), {
      query: "Old project memory",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(oldKeyword.results.map((item) => item.content)).not.toContain("Old project memory");
    const newKeyword = await searchMemory(keywordDeps(db), {
      query: "Alpha memory",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(newKeyword.results[0]?.content).toBe("Alpha memory");
    testDb.close();
  });

  it("rolls back graph, FTS5, and vector bookkeeping when replace execution fails", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    await createRelations(db, "project", [
      { from: "Existing", to: "Existing", relationType: "self" },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    await processVectorSync({
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
    });
    const beforeGraph = await readGraph(db, "project");
    const beforeStates = testDb.query(
      "SELECT observation_id, scope, model, dimensions, content_hash FROM observation_vectors ORDER BY observation_id",
    );
    expect(beforeStates).toHaveLength(1);
    expect(vector.countVectors()).toBe(1);

    testDb.run(
      "CREATE TRIGGER fail_import_observations BEFORE INSERT ON observations " +
        "WHEN new.content = 'boom' BEGIN SELECT RAISE(ABORT, 'simulated import failure'); END;",
    );
    const replacement = [
      entityLine("Replacement", "note", ["safe first", "boom", "safe after"]),
      relationLine("Replacement", "Replacement", "self"),
    ].join("\n");

    await expect(importJsonl(db, "project", replacement, "replace")).rejects.toThrow(
      /simulated import failure/,
    );
    expect(await readGraph(db, "project")).toEqual(beforeGraph);
    expect(
      testDb.query(
        "SELECT observation_id, scope, model, dimensions, content_hash FROM observation_vectors ORDER BY observation_id",
      ),
    ).toEqual(beforeStates);
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_delete_queue")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM observations_fts")[0]).toEqual({ n: 1 });
    expect(vector.countVectors()).toBe(1);

    const oldKeyword = await searchMemory(keywordDeps(db), {
      query: "Old project memory",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(oldKeyword.results).toHaveLength(1);
    const replacementKeyword = await searchMemory(keywordDeps(db), {
      query: "Replacement",
      scope: "project",
      mode: "keyword",
      limit: 5,
    });
    expect(replacementKeyword.results).toEqual([]);
    testDb.close();
  });

  it("keeps the vector index consistent after replacement without touching other scopes", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Old", entityType: "note", observations: ["old semantic vector memory"] },
    ]);
    await createEntities(db, "personal", [
      { name: "Keep", entityType: "note", observations: ["personal semantic vector memory"] },
    ]);
    const provider = new FakeEmbeddingProvider();
    const vector = new FakeVectorIndex();
    const syncOptions = {
      db,
      vectorIndex: vector,
      embeddingProvider: provider,
      model: provider.model,
      dimensions: provider.dimensions,
      retryBaseMs: 0,
      upsertLimit: 20,
    };
    await processVectorSync(syncOptions);
    expect(vector.countVectors()).toBe(2);
    const oldProjectId = testDb.query<{ id: number }>(
      "SELECT id FROM observations WHERE scope = 'project'",
    )[0].id;
    const personalId = testDb.query<{ id: number }>(
      "SELECT id FROM observations WHERE scope = 'personal'",
    )[0].id;

    const replacement = [
      entityLine("NewAlpha", "technology", ["new alpha semantic memory"]),
      entityLine("NewBeta", "technology", ["new beta semantic memory"]),
    ].join("\n");
    const result = await importJsonl(db, "project", replacement, "replace");
    expect(result).toEqual({ entities: 2, observations: 2, relations: 0, skippedLines: 0 });

    const summary = await processVectorSync(syncOptions);
    expect(summary.deletes).toBe(1);
    expect(summary.upserts).toBe(2);
    expect(summary.pendingUpserts).toBe(0);
    expect(summary.pendingDeletes).toBe(0);
    expect(vector.countVectors()).toBe(3);
    expect(vector.deletedIds).toContain(`obs-${oldProjectId}`);
    expect(vector.idsInNamespace("personal")).toEqual([`obs-${personalId}`]);
    const projectIds = testDb
      .query<{ id: number }>("SELECT id FROM observations WHERE scope = 'project' ORDER BY id")
      .map((row) => `obs-${row.id}`);
    expect(vector.idsInNamespace("project").sort()).toEqual(projectIds.sort());
    expect(testDb.query("SELECT COUNT(*) AS n FROM observation_vectors")[0]).toEqual({ n: 3 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_outbox")[0]).toEqual({ n: 0 });
    expect(testDb.query("SELECT COUNT(*) AS n FROM vector_delete_queue")[0]).toEqual({ n: 0 });

    const semanticDeps: SearchDependencies = {
      db,
      semanticEnabled: true,
      embeddingProvider: provider,
      vectorIndex: vector,
      minScore: 0.1,
      vectorizeTimeoutMs: 1000,
      rrfK: 60,
    };
    const oldSemantic = await searchMemory(semanticDeps, {
      query: "old semantic vector memory",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(oldSemantic.results.map((item) => item.content)).not.toContain("old semantic vector memory");
    const newSemantic = await searchMemory(semanticDeps, {
      query: "new alpha semantic memory",
      scope: "project",
      mode: "semantic",
      limit: 5,
    });
    expect(newSemantic.results[0]?.content).toBe("new alpha semantic memory");
    const personalSemantic = await searchMemory(semanticDeps, {
      query: "personal semantic vector memory",
      scope: "personal",
      mode: "semantic",
      limit: 5,
    });
    expect(personalSemantic.results[0]?.content).toBe("personal semantic vector memory");
    testDb.close();
  });

  it("keeps merge mode non-destructive, skips invalid and dangling lines, and reports accurate stats", async () => {
    const testDb = new TestD1();
    const db = testDb.asD1();
    await createEntities(db, "project", [
      { name: "Existing", entityType: "note", observations: ["Old project memory"] },
    ]);
    await createEntities(db, "personal", [
      { name: "Outsider", entityType: "note", observations: ["Other scope memory"] },
    ]);
    const personalBefore = await readGraph(db, "personal");

    const payload = [
      entityLine("Existing", "technology", ["Old project memory", "New project memory"]),
      entityLine("Added", "note", ["Added memory"]),
      relationLine("Added", "Existing", "links"),
      relationLine("Added", "Missing", "dangling"),
      relationLine("Added", "Outsider", "crossScope"),
      "not valid json",
    ].join("\n");
    const result = await importJsonl(db, "project", payload, "merge");
    expect(result).toEqual({ entities: 2, observations: 3, relations: 1, skippedLines: 3 });

    const graph = await readGraph(db, "project");
    expect(graph.entities).toEqual([
      { name: "Added", entityType: "note", observations: ["Added memory"], scope: "project" },
      {
        name: "Existing",
        entityType: "technology",
        observations: ["Old project memory", "New project memory"],
        scope: "project",
      },
    ]);
    expect(graph.relations).toEqual([
      { from: "Added", to: "Existing", relationType: "links", scope: "project" },
    ]);
    expect(await readGraph(db, "personal")).toEqual(personalBefore);

    const again = await importJsonl(db, "project", payload, "merge");
    expect(again).toEqual(result);
    expect(await readGraph(db, "project")).toEqual(graph);
    expect(testDb.query("SELECT COUNT(*) AS n FROM observations WHERE scope = 'project'")[0]).toEqual({
      n: 3,
    });
    expect(testDb.query("SELECT COUNT(*) AS n FROM relations WHERE scope = 'project'")[0]).toEqual({
      n: 1,
    });
    testDb.close();
  });
});
