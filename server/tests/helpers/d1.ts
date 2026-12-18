import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations",
);

function normalizeValues(values: unknown[]): SQLInputValue[] {
  return values.map((value) => {
    if (value === undefined) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    return value as SQLInputValue;
  });
}

export interface TestResult<T = unknown> {
  success: true;
  results: T[];
  meta: { changes: number; last_row_id: number };
}

class TestStatement {
  constructor(
    private readonly raw: DatabaseSync,
    readonly sql: string,
    readonly params: SQLInputValue[] = [],
  ) {}

  bind(...values: unknown[]) {
    return new TestStatement(this.raw, this.sql, normalizeValues(values));
  }

  async all<T = Record<string, unknown>>(): Promise<TestResult<T>> {
    const rows = this.raw.prepare(this.sql).all(...this.params) as T[];
    return { success: true, results: rows, meta: { changes: 0, last_row_id: 0 } };
  }

  async run<T = Record<string, unknown>>(): Promise<TestResult<T>> {
    const info = this.raw.prepare(this.sql).run(...this.params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
    };
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const row = this.raw.prepare(this.sql).get(...this.params) as T | undefined;
    return row ?? null;
  }
}

/**
 * In-memory D1-compatible adapter backed by Node's built-in node:sqlite.
 * Applies the real SQL migrations (including FTS5 tables and triggers).
 */
export class TestD1 {
  readonly raw: DatabaseSync;

  constructor(options: { migrations?: string[] } = {}) {
    this.raw = new DatabaseSync(":memory:");
    this.raw.exec("PRAGMA foreign_keys = ON");
    const migrations = options.migrations ?? fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const migration of migrations) this.applyMigration(migration);
  }

  applyMigration(name: string): void {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8");
    this.raw.exec(sql);
  }

  prepare(sql: string): TestStatement {
    return new TestStatement(this.raw, sql);
  }

  async batch<T = unknown>(statements: TestStatement[]): Promise<TestResult<T>[]> {
    this.raw.exec("BEGIN");
    try {
      const results: TestResult<T>[] = [];
      for (const statement of statements) {
        const isRead = /^\s*(SELECT|WITH|PRAGMA)\b/i.test(statement.sql);
        const result = isRead ? await statement.all<T>() : await statement.run<T>();
        results.push(result);
      }
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }

  asD1(): D1Database {
    return this as unknown as D1Database;
  }

  query<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.raw.prepare(sql).all(...normalizeValues(params)) as T[];
  }

  run(sql: string, ...params: unknown[]) {
    return this.raw.prepare(sql).run(...normalizeValues(params));
  }

  close(): void {
    this.raw.close();
  }
}
