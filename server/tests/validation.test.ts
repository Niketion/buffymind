import { describe, expect, it } from "vitest";
import {
  addObservationsInputSchema,
  createEntitiesInputSchema,
  createRelationsInputSchema,
  deleteEntitiesInputSchema,
  getMemoryPolicyInputSchema,
  importMemoryInputSchema,
  indexStatusInputSchema,
  jsonlEntityRecordSchema,
  jsonlRelationRecordSchema,
  openNodesInputSchema,
  searchMemoryInputSchema,
  syncIndexInputSchema,
} from "../src/search/validation";

describe("search_memory input validation", () => {
  it("applies documented defaults", () => {
    const parsed = searchMemoryInputSchema.parse({ query: "PostgreSQL" });
    expect(parsed).toEqual({ query: "PostgreSQL", mode: "hybrid", limit: 5 });
  });

  it("accepts all scopes and modes", () => {
    for (const scope of ["personal", "professional", "project"] as const) {
      for (const mode of ["keyword", "semantic", "hybrid"] as const) {
        const parsed = searchMemoryInputSchema.parse({ query: "test", scope, mode, limit: 20 });
        expect(parsed.scope).toBe(scope);
        expect(parsed.mode).toBe(mode);
        expect(parsed.limit).toBe(20);
      }
    }
  });

  it("rejects empty, whitespace-only and too long queries", () => {
    expect(searchMemoryInputSchema.safeParse({ query: "" }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "   \n " }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "x".repeat(501) }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects invalid mode, scope and limit values", () => {
    expect(searchMemoryInputSchema.safeParse({ query: "x", mode: "vector" }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "x", scope: "work" }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "x", limit: 0 }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "x", limit: 21 }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "x", limit: 2.5 }).success).toBe(false);
    expect(searchMemoryInputSchema.safeParse({ query: "x", limit: "5" }).success).toBe(false);
  });

  it("validates index maintenance and policy inputs", () => {
    expect(getMemoryPolicyInputSchema.parse({})).toEqual({});
    expect(indexStatusInputSchema.parse({})).toEqual({});
    expect(indexStatusInputSchema.safeParse({ scope: "bad" }).success).toBe(false);
    expect(syncIndexInputSchema.parse({})).toEqual({ limit: 10, rebuild: false });
    expect(syncIndexInputSchema.parse({ retryExhausted: true })).toEqual({
      limit: 10,
      rebuild: false,
      retryExhausted: true,
    });
    expect(syncIndexInputSchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(syncIndexInputSchema.safeParse({ limit: 0 }).success).toBe(false);
  });

  it("enforces input size and count limits on memory writes and imports", () => {
    const observation = "x".repeat(8001);
    const tooMany = Array.from({ length: 101 }, (_, index) => `Observation ${index}`);
    expect(
      createEntitiesInputSchema.safeParse({
        entities: [{ name: "ok", entityType: "note", observations: [observation] }],
      }).success,
    ).toBe(false);
    expect(
      createEntitiesInputSchema.safeParse({
        entities: [{ name: "ok", entityType: "note", observations: tooMany }],
      }).success,
    ).toBe(false);
    expect(
      createEntitiesInputSchema.safeParse({
        entities: Array.from({ length: 101 }, (_, index) => ({ name: `e${index}`, entityType: "note" })),
      }).success,
    ).toBe(false);
    expect(
      createEntitiesInputSchema.safeParse({
        entities: [{ name: "x".repeat(201), entityType: "note" }],
      }).success,
    ).toBe(false);
    expect(addObservationsInputSchema.safeParse({ observations: [{ entityName: "e", contents: [observation] }] }).success).toBe(false);
    expect(deleteEntitiesInputSchema.safeParse({ entityNames: Array.from({ length: 101 }, (_, i) => `e${i}`) }).success).toBe(false);
    expect(
      createRelationsInputSchema.safeParse({
        relations: [{ from: "a", to: "b", relationType: "x".repeat(101) }],
      }).success,
    ).toBe(false);
    expect(importMemoryInputSchema.safeParse({ jsonl: "x".repeat(1_000_001) }).success).toBe(false);
    expect(importMemoryInputSchema.safeParse({ jsonl: "{}", scope: "work" }).success).toBe(false);
    expect(openNodesInputSchema.safeParse({ names: Array.from({ length: 101 }, (_, i) => `n${i}`) }).success).toBe(false);
  });

  it("validates JSONL entity and relation records with the shared limits", () => {
    expect(
      jsonlEntityRecordSchema.safeParse({
        type: "entity",
        name: "Example",
        entityType: "note",
        observations: ["Text"],
      }).success,
    ).toBe(true);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "   " }).success).toBe(false);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "x".repeat(201) }).success).toBe(false);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "A", entityType: 42 }).success).toBe(false);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "A", entityType: "x".repeat(101) }).success).toBe(false);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "A", observations: "bad" }).success).toBe(false);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "A", observations: ["ok", 1] }).success).toBe(false);
    expect(jsonlEntityRecordSchema.safeParse({ type: "entity", name: "A", observations: ["x".repeat(8001)] }).success).toBe(false);

    expect(
      jsonlRelationRecordSchema.safeParse({ type: "relation", from: "A", to: "B", relationType: "uses" }).success,
    ).toBe(true);
    expect(jsonlRelationRecordSchema.safeParse({ type: "relation", from: " ", to: "B", relationType: "uses" }).success).toBe(false);
    expect(jsonlRelationRecordSchema.safeParse({ type: "relation", from: "A", to: 42, relationType: "uses" }).success).toBe(false);
    expect(jsonlRelationRecordSchema.safeParse({ type: "relation", from: "A", to: "B", relationType: "x".repeat(101) }).success).toBe(false);
  });
});
