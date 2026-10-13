/**
 * user.db: the family's own data in SQLite (D-042), separate from the bundled food table so a data
 * update never touches it. Never overwritten or deleted by the app; changed only through the
 * numbered migrations below, each applied once inside a transaction and recorded in
 * `schema_migrations`. A shape change is a new migration appended to the list, never an edit to an
 * applied one.
 *
 * Tables (v1):
 *   people(id, name, created_at)
 *   person_limits(person_id, nutrient, value)        daily limits; nutrient ∈ DailyLimitKey, units DAILY_LIMIT_UNITS
 *   usual_day_items(id, person_id, food_id, grams, label, sort)   the standard-day baseline
 *   household_recipes(id, name_en, name_gu, cooked_weight_g, note, created_at, updated_at)
 *   household_recipe_items(recipe_id, sort, food_id, grams)       weighed ingredients, per recipe
 *   settings(key, value)                             'active_person' → people.id
 * People own their limits and usual day (ON DELETE CASCADE; foreign keys are on per connection).
 * The app is for one person (D-059): the per-person tables stay as they are, and
 * `peopleService.ensurePerson()` picks (or creates) the one row that limits and the usual day use.
 * Rows of other people from earlier builds are kept untouched, never deleted.
 */
import { openUserDatabase } from "./db/expoSqlite";
import type { SqlDatabase } from "./db/types";

export interface UserDbMigration {
  version: number;
  name: string;
  sql: string;
}

export const USER_DB_MIGRATIONS: readonly UserDbMigration[] = [
  {
    version: 1,
    name: "people, limits, usual day, household recipes, settings",
    sql: `
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at TEXT NOT NULL
);

CREATE TABLE person_limits (
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  nutrient TEXT NOT NULL CHECK (nutrient IN ('calories', 'potassium', 'phosphorus', 'sodium', 'protein')),
  value REAL NOT NULL CHECK (value > 0),
  PRIMARY KEY (person_id, nutrient)
) WITHOUT ROWID;

CREATE TABLE usual_day_items (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  food_id TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  label TEXT,
  sort INTEGER NOT NULL
);
CREATE INDEX usual_day_items_person ON usual_day_items(person_id, sort);

CREATE TABLE household_recipes (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL CHECK (length(trim(name_en)) > 0),
  name_gu TEXT,
  cooked_weight_g REAL CHECK (cooked_weight_g IS NULL OR cooked_weight_g > 0),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE household_recipe_items (
  recipe_id TEXT NOT NULL REFERENCES household_recipes(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL,
  food_id TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  PRIMARY KEY (recipe_id, sort)
) WITHOUT ROWID;

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
`,
  },
];

/**
 * Applies every migration not yet recorded, in order, each in its own transaction. Safe to run on
 * every launch (a second run applies nothing). Refuses a database migrated by a newer app version.
 * Returns the versions it applied.
 */
export async function migrateUserDb(
  db: SqlDatabase,
  migrations: readonly UserDbMigration[] = USER_DB_MIGRATIONS
): Promise<number[]> {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`user.db migration ${i} has version ${m.version}, expected ${i + 1}`);
  });
  await db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)"
  );
  const applied = new Set(
    (await db.getAll<{ version: number }>("SELECT version FROM schema_migrations")).map((r) => r.version)
  );
  const newest = Math.max(0, ...applied);
  if (newest > migrations.length) {
    throw new Error(`user.db is at version ${newest}; this app knows up to ${migrations.length}`);
  }
  const done: number[] = [];
  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)", [
        m.version,
        m.name,
        new Date().toISOString(),
      ]);
    });
    done.push(m.version);
  }
  return done;
}

/** Memoised open + migrate. A failure is not cached, so the next call retries; it is rethrown (D-037). */
export function createUserDbProvider(open: () => Promise<SqlDatabase>): () => Promise<SqlDatabase> {
  let pending: Promise<SqlDatabase> | null = null;
  return () => {
    if (!pending) {
      const opening = open().then(async (db) => {
        await migrateUserDb(db);
        return db;
      });
      pending = opening;
      opening.catch(() => {
        if (pending === opening) pending = null;
      });
    }
    return pending;
  };
}

/** The app's user.db, opened and migrated on first use. */
export const getUserDb = createUserDbProvider(openUserDatabase);
