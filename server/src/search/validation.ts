import { z } from "zod";
import { MAX_IMPORT_JSONL_CHARS, MAX_SEARCH_LIMIT } from "../config";
import { SEARCH_MODES } from "./types";

export const SCOPES = ["personal", "professional", "project"] as const;
export type Scope = (typeof SCOPES)[number];

export const MAX_ENTITY_NAME_CHARS = 200;
export const MAX_ENTITY_TYPE_CHARS = 100;
export const MAX_OBSERVATION_CHARS = 8000;
export const MAX_ITEMS_PER_CALL = 100;

export const scopeSchema = z.enum(SCOPES);
export const scopeOptionalSchema = scopeSchema.optional();

export const searchMemoryInputSchema = z.object({
  query: z
    .string()
    .min(1, "query must not be empty")
    .max(500, "query must be at most 500 characters")
    .refine((value) => value.trim().length > 0, "query must not be empty"),
  scope: scopeOptionalSchema,
  mode: z.enum(SEARCH_MODES).default("hybrid"),
  limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).default(5),
});

export const getMemoryPolicyInputSchema = z.object({});

export const indexStatusInputSchema = z.object({
  scope: scopeOptionalSchema,
});

export const syncIndexInputSchema = z.object({
  scope: scopeOptionalSchema,
  limit: z.number().int().min(1).max(50).default(10),
  rebuild: z.boolean().default(false),
  retryExhausted: z.boolean().optional(),
});

export const createEntitiesInputSchema = z.object({
  entities: z
    .array(
      z.object({
        name: z.string().max(MAX_ENTITY_NAME_CHARS),
        entityType: z.string().max(MAX_ENTITY_TYPE_CHARS),
        observations: z.array(z.string().max(MAX_OBSERVATION_CHARS)).max(MAX_ITEMS_PER_CALL).optional(),
      }),
    )
    .max(MAX_ITEMS_PER_CALL),
  scope: scopeSchema.default("personal"),
});

export const addObservationsInputSchema = z.object({
  observations: z
    .array(
      z.object({
        entityName: z.string().max(MAX_ENTITY_NAME_CHARS),
        contents: z.array(z.string().max(MAX_OBSERVATION_CHARS)).max(MAX_ITEMS_PER_CALL),
      }),
    )
    .max(MAX_ITEMS_PER_CALL),
  scope: scopeSchema.default("personal"),
});

export const relationSchema = z.object({
  from: z.string().max(MAX_ENTITY_NAME_CHARS),
  to: z.string().max(MAX_ENTITY_NAME_CHARS),
  relationType: z.string().max(MAX_ENTITY_TYPE_CHARS),
});

export const createRelationsInputSchema = z.object({
  relations: z.array(relationSchema).max(MAX_ITEMS_PER_CALL),
  scope: scopeSchema.default("personal"),
});

export const deleteRelationsInputSchema = z.object({
  relations: z.array(relationSchema).max(MAX_ITEMS_PER_CALL),
  scope: scopeSchema.default("personal"),
});

export const deleteEntitiesInputSchema = z.object({
  entityNames: z.array(z.string().max(MAX_ENTITY_NAME_CHARS)).max(MAX_ITEMS_PER_CALL),
  scope: scopeSchema.default("personal"),
});

export const deleteObservationsInputSchema = z.object({
  deletions: z
    .array(
      z.object({
        entityName: z.string().max(MAX_ENTITY_NAME_CHARS),
        observations: z.array(z.string().max(MAX_OBSERVATION_CHARS)).max(MAX_ITEMS_PER_CALL),
      }),
    )
    .max(MAX_ITEMS_PER_CALL),
  scope: scopeSchema.default("personal"),
});

const requiredJsonlString = (field: string, max: number) =>
  z
    .string({ error: `${field} must be a string` })
    .max(max, `${field} must be at most ${max} characters`)
    .refine((value) => value.trim().length > 0, `${field} must not be empty`);

export const jsonlEntityRecordSchema = z.object({
  type: z.literal("entity"),
  name: requiredJsonlString("name", MAX_ENTITY_NAME_CHARS),
  entityType: z
    .string({ error: "entityType must be a string" })
    .max(MAX_ENTITY_TYPE_CHARS, `entityType must be at most ${MAX_ENTITY_TYPE_CHARS} characters`)
    .optional(),
  observations: z
    .array(
      z
        .string({ error: "observation must be a string" })
        .max(MAX_OBSERVATION_CHARS, `observation must be at most ${MAX_OBSERVATION_CHARS} characters`),
      { error: "observations must be an array of strings" },
    )
    .optional(),
});

export const jsonlRelationRecordSchema = z.object({
  type: z.literal("relation"),
  from: requiredJsonlString("from", MAX_ENTITY_NAME_CHARS),
  to: requiredJsonlString("to", MAX_ENTITY_NAME_CHARS),
  relationType: requiredJsonlString("relationType", MAX_ENTITY_TYPE_CHARS),
});

export const importMemoryInputSchema = z.object({
  jsonl: z.string().max(MAX_IMPORT_JSONL_CHARS, "jsonl payload is too large"),
  scope: scopeSchema.default("personal"),
  mode: z.enum(["merge", "replace"]).default("merge"),
});

export const readGraphInputSchema = z.object({ scope: scopeOptionalSchema });

export const searchNodesInputSchema = z.object({
  query: z.string().max(500),
  scope: scopeOptionalSchema,
});

export const openNodesInputSchema = z.object({
  names: z.array(z.string().max(MAX_ENTITY_NAME_CHARS)).max(MAX_ITEMS_PER_CALL),
  scope: scopeOptionalSchema,
});

export const exportMemoryInputSchema = z.object({ scope: scopeSchema.default("personal") });

export type SearchMemoryInput = z.infer<typeof searchMemoryInputSchema>;
export type IndexStatusInput = z.infer<typeof indexStatusInputSchema>;
export type SyncIndexInput = z.infer<typeof syncIndexInputSchema>;
