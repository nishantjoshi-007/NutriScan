/**
 * expo-sqlite adapter for the `SqlDatabase` surface, and the two openers the services use on device:
 *
 * - `openBundledFoodDatabase()`: the read-only food table. Does what `<SQLiteProvider assetSource>`
 *   does (expo-sqlite v57 docs, "Import an existing database"), but outside React, because services
 *   are plain modules: resolve the asset with expo-asset, copy it once into expo-sqlite's database
 *   directory under its versioned name, then open it. A new data version is a new file name, so the
 *   old copy is never reused (expo-sqlite's `forceOverwrite` defaults to false; we never overwrite).
 *   The copy goes through a temporary file and a move, so an interrupted first launch cannot leave a
 *   half-written table behind; older `foods-*.db` copies are deleted.
 * - `openUserDatabase()`: `user.db`, the family's own data. Never copied over, never deleted here.
 *
 * Calls on one connection are serialised, and `transaction()` runs BEGIN IMMEDIATE … COMMIT on the
 * same connection. expo-sqlite's `withExclusiveTransactionAsync` opens a second connection on which
 * `PRAGMA foreign_keys` is off, so ON DELETE CASCADE would silently not run; this avoids that.
 */
import { Asset } from "expo-asset";
import { Directory, File } from "expo-file-system";
import * as SQLite from "expo-sqlite";
import { logger } from "../../utils/logger";
import { FOOD_DATA_VERSION, FOOD_DB_FILE_NAME, FOOD_SCHEMA_VERSION } from "./foodSchema";
import { FOOD_DB_ASSET } from "./foodTableAsset";
import type { RunResult, SqlDatabase, SqlValue } from "./types";

export const USER_DB_FILE_NAME = "user.db";

class ExpoSqlDatabase implements SqlDatabase {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: SQLite.SQLiteDatabase,
    private readonly inTransaction = false
  ) {}

  /** One operation at a time on this connection; inside a transaction the caller already holds the turn. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTransaction) return fn();
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  getAll<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.serial(() => this.db.getAllAsync<T>(sql, [...params]));
  }

  getFirst<T>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    return this.serial(async () => (await this.db.getFirstAsync<T>(sql, [...params])) ?? null);
  }

  run(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    return this.serial(async () => {
      const r = await this.db.runAsync(sql, [...params]);
      return { changes: r.changes, lastInsertRowId: r.lastInsertRowId };
    });
  }

  exec(sql: string): Promise<void> {
    return this.serial(() => this.db.execAsync(sql));
  }

  transaction<T>(task: (tx: SqlDatabase) => Promise<T>): Promise<T> {
    if (this.inTransaction) return Promise.reject(new Error("Nested transactions are not supported"));
    return this.serial(async () => {
      await this.db.execAsync("BEGIN IMMEDIATE");
      try {
        const result = await task(new ExpoSqlDatabase(this.db, true));
        await this.db.execAsync("COMMIT");
        return result;
      } catch (error) {
        try {
          await this.db.execAsync("ROLLBACK");
        } catch (rollbackError) {
          logger.error("SQLite rollback failed", rollbackError);
        }
        throw error;
      }
    });
  }
}

export function wrapExpoDatabase(db: SQLite.SQLiteDatabase): SqlDatabase {
  return new ExpoSqlDatabase(db);
}

function databaseDirectory(): Directory {
  const path = String(SQLite.defaultDatabaseDirectory);
  return new Directory(path.startsWith("file://") ? path : `file://${path}`);
}

const STALE_FOOD_FILE = /^foods-.+\.db(-wal|-shm|-journal|\.tmp)?$/;

function removeStaleFoodCopies(dir: Directory): void {
  for (const entry of dir.list()) {
    if (!(entry instanceof File) || !STALE_FOOD_FILE.test(entry.name)) continue;
    if (entry.name === FOOD_DB_FILE_NAME || entry.name.startsWith(`${FOOD_DB_FILE_NAME}-`)) continue;
    try {
      entry.delete();
    } catch (error) {
      logger.warn(`Could not delete an old food table copy (${entry.name})`, error);
    }
  }
}

async function copyBundledFoodTable(dir: Directory, target: File): Promise<void> {
  const asset = Asset.fromModule(FOOD_DB_ASSET);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error("The bundled food table has no local file");
  const tmp = new File(dir, `${FOOD_DB_FILE_NAME}.tmp`);
  if (tmp.exists) tmp.delete();
  await new File(asset.localUri).copy(tmp);
  await tmp.move(target);
}

async function verifyFoodTable(db: SQLite.SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM meta WHERE key IN ('dataVersion', 'schemaVersion')"
  );
  const meta = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  if (meta.dataVersion !== FOOD_DATA_VERSION || meta.schemaVersion !== FOOD_SCHEMA_VERSION) {
    throw new Error(
      `Food table is version ${meta.dataVersion}/${meta.schemaVersion}, expected ${FOOD_DATA_VERSION}/${FOOD_SCHEMA_VERSION}`
    );
  }
}

/** Copies the bundled table on first use of this data version, opens it read-only and checks its version. Throws on failure. */
export async function openBundledFoodDatabase(): Promise<SqlDatabase> {
  const dir = databaseDirectory();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const target = new File(dir, FOOD_DB_FILE_NAME);
  if (!target.exists) await copyBundledFoodTable(dir, target);
  removeStaleFoodCopies(dir);

  let db: SQLite.SQLiteDatabase | null = null;
  try {
    db = await SQLite.openDatabaseAsync(FOOD_DB_FILE_NAME);
    await db.execAsync("PRAGMA query_only = ON");
    await verifyFoodTable(db);
    return wrapExpoDatabase(db);
  } catch (error) {
    // A copy that does not open or has the wrong version is useless: drop it so the next call copies again.
    try {
      await db?.closeAsync();
      if (target.exists) target.delete();
    } catch (cleanupError) {
      logger.warn("Could not remove a bad food table copy", cleanupError);
    }
    throw error;
  }
}

/** Opens (creating if needed) user.db with WAL and foreign keys on. Migrations are the caller's job (userDb.ts). */
export async function openUserDatabase(): Promise<SqlDatabase> {
  const db = await SQLite.openDatabaseAsync(USER_DB_FILE_NAME);
  await db.execAsync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  return wrapExpoDatabase(db);
}
