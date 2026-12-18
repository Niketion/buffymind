import { describe, expect, it } from "vitest";
import { TestD1 } from "./helpers/d1";

describe("hybrid search migration", () => {
  it("applies schema, FTS5 table/triggers and backfills existing observations", () => {
    const testDb = new TestD1({ migrations: ["0001_init.sql"] });
    testDb.run(
      "INSERT INTO entities (scope, name, entity_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      "project",
      "PostgreSQL",
      "technology",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    testDb.run(
      "INSERT INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)",
      "project",
      "PostgreSQL",
      "Preferisce PostgreSQL come database relazionale",
      "2026-01-01T00:00:00.000Z",
    );

    testDb.applyMigration("0002_hybrid_search.sql");

    const ftsRows = testDb.query<{ id: number }>(
      "SELECT rowid AS id FROM observations_fts WHERE observations_fts MATCH ?",
      '"PostgreSQL"',
    );
    expect(ftsRows).toHaveLength(1);
    const outbox = testDb.query<{ observation_id: number }>("SELECT observation_id FROM vector_outbox");
    expect(outbox).toEqual([{ observation_id: 1 }]);

    // New inserts are synchronized by triggers in the same transaction.
    testDb.run(
      "INSERT INTO entities (scope, name, entity_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      "personal",
      "Profilo",
      "person",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    testDb.run(
      "INSERT INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)",
      "personal",
      "Profilo",
      "Vive a Milano",
      "2026-01-01T00:00:00.000Z",
    );
    expect(testDb.query("SELECT observation_id FROM vector_outbox ORDER BY observation_id")).toHaveLength(2);
    expect(
      testDb.query("SELECT rowid FROM observations_fts WHERE observations_fts MATCH ?", '"Milano"'),
    ).toHaveLength(1);

    // Deletes remove the FTS row and create a vector delete task.
    testDb.run("DELETE FROM observations WHERE id = 2");
    expect(
      testDb.query("SELECT rowid FROM observations_fts WHERE observations_fts MATCH ?", '"Milano"'),
    ).toHaveLength(0);
    expect(testDb.query("SELECT vector_id FROM vector_delete_queue")).toEqual([{ vector_id: "obs-2" }]);
    testDb.close();
  });

  it("applies hardening migration 0003 without changing existing data", () => {
    const testDb = new TestD1({ migrations: ["0001_init.sql", "0002_hybrid_search.sql"] });
    testDb.run(
      "INSERT INTO entities (scope, name, entity_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      "project",
      "BuffyMind",
      "project",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    testDb.run(
      "INSERT INTO observations (scope, entity_name, content, created_at) VALUES (?, ?, ?, ?)",
      "project",
      "BuffyMind",
      "Existing observation",
      "2026-01-01T00:00:00.000Z",
    );
    testDb.applyMigration("0003_hardening.sql");
    expect(testDb.query("SELECT observation_id, exhausted_at FROM vector_outbox")).toEqual([
      { observation_id: 1, exhausted_at: null },
    ]);
    testDb.run(
      "INSERT INTO observation_vectors (observation_id, scope, vector_id, model, dimensions, content_hash, indexed_at) VALUES (1, 'project', 'obs-1', 'm', 4, 'h', '2026-01-01T00:00:00.000Z')",
    );
    expect(testDb.query("SELECT schema_version FROM observation_vectors")).toEqual([{ schema_version: "v1" }]);
    expect(testDb.query("SELECT * FROM index_meta")).toEqual([]);
    testDb.close();
  });
});
