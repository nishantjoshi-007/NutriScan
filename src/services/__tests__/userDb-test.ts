/**
 * user.db migrations on an in-memory node:sqlite database (the same SQL expo-sqlite runs on device).
 */
import { openNodeDatabase } from "../db/nodeSqlite";
import type { SqlDatabase } from "../db/types";
import { createUserDbProvider, migrateUserDb, USER_DB_MIGRATIONS, type UserDbMigration } from "../userDb";

jest.mock("../db/expoSqlite", () => ({ openBundledFoodDatabase: jest.fn(), openUserDatabase: jest.fn() }));

async function freshDb(): Promise<SqlDatabase> {
  const db = openNodeDatabase(":memory:");
  await db.exec("PRAGMA foreign_keys = ON");
  return db;
}

const tables = async (db: SqlDatabase) =>
  (
    await db.getAll<{ name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
  ).map((r) => r.name);

test("v1 creates every table and records itself", async () => {
  const db = await freshDb();
  await expect(migrateUserDb(db)).resolves.toEqual([1]);
  expect(await tables(db)).toEqual([
    "household_recipe_items",
    "household_recipes",
    "people",
    "person_limits",
    "schema_migrations",
    "settings",
    "usual_day_items",
  ]);
  const rows = await db.getAll<{ version: number; name: string }>("SELECT version, name FROM schema_migrations");
  expect(rows).toEqual([{ version: 1, name: USER_DB_MIGRATIONS[0].name }]);
});

test("migrations are idempotent: a second and third run apply nothing and keep the data", async () => {
  const db = await freshDb();
  await migrateUserDb(db);
  await db.run("INSERT INTO people (id, name, created_at) VALUES ('p1', 'Ba', '2026-10-12T00:00:00Z')");
  await expect(migrateUserDb(db)).resolves.toEqual([]);
  await expect(migrateUserDb(db)).resolves.toEqual([]);
  expect(await db.getAll("SELECT id, name FROM people")).toEqual([{ id: "p1", name: "Ba" }]);
  expect((await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM schema_migrations"))?.n).toBe(1);
});

test("a later migration applies on top of an existing database", async () => {
  const db = await freshDb();
  await migrateUserDb(db);
  const v2: UserDbMigration = { version: 2, name: "notes", sql: "ALTER TABLE people ADD COLUMN notes TEXT;" };
  await expect(migrateUserDb(db, [...USER_DB_MIGRATIONS, v2])).resolves.toEqual([2]);
  await expect(migrateUserDb(db, [...USER_DB_MIGRATIONS, v2])).resolves.toEqual([]);
});

test("a failing migration rolls back completely and is not recorded", async () => {
  const db = await freshDb();
  await migrateUserDb(db);
  const bad: UserDbMigration = {
    version: 2,
    name: "half",
    sql: "CREATE TABLE half_done (x INTEGER); INSERT INTO no_such_table VALUES (1);",
  };
  await expect(migrateUserDb(db, [...USER_DB_MIGRATIONS, bad])).rejects.toThrow(/no_such_table/);
  expect(await tables(db)).not.toContain("half_done");
  expect((await db.getFirst<{ v: number }>("SELECT max(version) AS v FROM schema_migrations"))?.v).toBe(1);
});

test("a database from a newer app version is refused, not touched", async () => {
  const db = await freshDb();
  await migrateUserDb(db);
  await db.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (9, 'future', 'x')");
  await expect(migrateUserDb(db)).rejects.toThrow(/version 9/);
});

test("migration versions must be 1..n in order", async () => {
  const db = await freshDb();
  await expect(migrateUserDb(db, [{ version: 2, name: "gap", sql: "" }])).rejects.toThrow(/expected 1/);
});

test("deleting a person cascades to limits and usual day (foreign keys on)", async () => {
  const db = await freshDb();
  await migrateUserDb(db);
  await db.run("INSERT INTO people (id, name, created_at) VALUES ('p1', 'Ba', 'now')");
  await db.run("INSERT INTO person_limits (person_id, nutrient, value) VALUES ('p1', 'potassium', 2000)");
  await db.run(
    "INSERT INTO usual_day_items (id, person_id, food_id, grams, label, sort) VALUES ('i1', 'p1', 'fndds:1', 40, NULL, 0)"
  );
  await db.run("DELETE FROM people WHERE id = 'p1'");
  expect((await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM person_limits"))?.n).toBe(0);
  expect((await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM usual_day_items"))?.n).toBe(0);
});

test("constraints reject bad values", async () => {
  const db = await freshDb();
  await migrateUserDb(db);
  await expect(db.run("INSERT INTO people (id, name, created_at) VALUES ('p', '  ', 'now')")).rejects.toThrow();
  await db.run("INSERT INTO people (id, name, created_at) VALUES ('p1', 'Ba', 'now')");
  await expect(
    db.run("INSERT INTO person_limits (person_id, nutrient, value) VALUES ('p1', 'oxalate', 10)")
  ).rejects.toThrow();
  await expect(
    db.run("INSERT INTO person_limits (person_id, nutrient, value) VALUES ('p1', 'sodium', 0)")
  ).rejects.toThrow();
  await expect(
    db.run("INSERT INTO usual_day_items (id, person_id, food_id, grams, sort) VALUES ('i', 'p1', 'f', -1, 0)")
  ).rejects.toThrow();
  await expect(
    db.run("INSERT INTO usual_day_items (id, person_id, food_id, grams, sort) VALUES ('i', 'nobody', 'f', 1, 0)")
  ).rejects.toThrow();
});

test("the provider opens and migrates once, and retries after a failure", async () => {
  let attempts = 0;
  const provider = createUserDbProvider(async () => {
    attempts++;
    if (attempts === 1) throw new Error("locked");
    return freshDb();
  });
  await expect(provider()).rejects.toThrow("locked");
  const db = await provider();
  expect(await provider()).toBe(db);
  expect(attempts).toBe(2);
  expect(await tables(db)).toContain("people");
});
