/**
 * The thin SQL surface the data services use, so the same SQL runs on device (expo-sqlite, see
 * `expoSqlite.ts`) and in Node (node:sqlite, see `nodeSqlite.ts`: Jest and the data build).
 *
 * Only what the services need: positional `?` parameters, rows as plain objects, one exclusive
 * transaction helper. Anything engine-specific (opening files, copying the bundled asset, PRAGMAs
 * that differ) stays in the two adapters.
 */
export type SqlValue = string | number | null;

export interface RunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface SqlDatabase {
  /** All rows. */
  getAll<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  /** First row, or null when there is none. */
  getFirst<T>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
  /** One statement that writes. */
  run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  /** One or more statements, no parameters, no result (DDL, PRAGMAs). */
  exec(sql: string): Promise<void>;
  /**
   * Runs `task` inside one transaction: committed when it resolves, rolled back when it throws
   * (the error is rethrown). Use the `tx` handle, not the outer database, inside the task.
   */
  transaction<T>(task: (tx: SqlDatabase) => Promise<T>): Promise<T>;
}
