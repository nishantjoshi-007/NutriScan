/// <reference types="node" />
/**
 * node:sqlite adapter for the `SqlDatabase` surface (Node 24, SQLite 3.50 with FTS5).
 *
 * NODE ONLY: used by Jest (the data-layer tests run the real SQL against the built food table and an
 * in-memory user.db) and by scripts/build-food-table.ts. Never import it from app code: Metro cannot
 * bundle `node:sqlite`, and on device the same SQL runs through `expoSqlite.ts`.
 *
 * node:sqlite is synchronous; the methods return resolved promises so callers are written once.
 */
import { DatabaseSync } from "node:sqlite";
import type { RunResult, SqlDatabase, SqlValue } from "./types";

export function wrapNodeDatabase(db: DatabaseSync): SqlDatabase {
  let depth = 0;
  const self: SqlDatabase = {
    async getAll<T>(sql: string, params: readonly SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirst<T>(sql: string, params: readonly SqlValue[] = []) {
      return (db.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async run(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async exec(sql: string) {
      db.exec(sql);
    },
    async transaction<T>(task: (tx: SqlDatabase) => Promise<T>): Promise<T> {
      if (depth > 0) throw new Error("Nested transactions are not supported");
      depth++;
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await task(self);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      } finally {
        depth--;
      }
    },
  };
  return self;
}

/** Opens a database file (or ":memory:") with node:sqlite and wraps it. */
export function openNodeDatabase(path: string, options: { readOnly?: boolean } = {}): SqlDatabase {
  return wrapNodeDatabase(new DatabaseSync(path, { readOnly: options.readOnly ?? false }));
}
