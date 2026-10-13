/**
 * People, their daily limits and their usual day (D-042), stored in user.db (src/services/userDb.ts).
 * Replaces the food log's role: "does this fit today" is the item on top of the person's standard day.
 *
 * Services never confirm or alert: delete just deletes (the screen confirms first). Every read and
 * write throws on storage failure (D-037).
 */
import { CKD_DAILY_LIMITS, type DailyLimitKey, type DailyLimits } from "../constants/ckdLimits";
import type { SqlDatabase } from "./db/types";
import foodTableService, { dayAmountsOf, type FoodTableService } from "./foodTableService";
import { getUserDb } from "./userDb";
import type { DayAmounts } from "../utils/verdict";

export interface Person {
  id: string;
  name: string;
  /** ISO timestamp. */
  createdAt: string;
}

export interface UsualDayItem {
  id: string;
  personId: string;
  foodId: string;
  grams: number;
  /** Optional household wording ("2 rotli at lunch"); the food's own name is shown otherwise. */
  label: string | null;
  sort: number;
}

export const PERSON_NAME_MAX_LENGTH = 60;
const ACTIVE_PERSON_KEY = "active_person";
const LIMIT_KEYS = Object.keys(CKD_DAILY_LIMITS) as DailyLimitKey[];
const DAY_FIELDS: (keyof DayAmounts)[] = ["calories", "potassium_mg", "phosphorus_mg", "sodium_mg", "protein_g"];

interface PersonRow {
  id: string;
  name: string;
  created_at: string;
}

interface ItemRow {
  id: string;
  person_id: string;
  food_id: string;
  grams: number;
  label: string | null;
  sort: number;
}

const toPerson = (r: PersonRow): Person => ({ id: r.id, name: r.name, createdAt: r.created_at });
const toItem = (r: ItemRow): UsualDayItem => ({
  id: r.id,
  personId: r.person_id,
  foodId: r.food_id,
  grams: r.grams,
  label: r.label,
  sort: r.sort,
});

function cleanName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) throw new Error("A person needs a name");
  if (trimmed.length > PERSON_NAME_MAX_LENGTH)
    throw new Error(`Names are at most ${PERSON_NAME_MAX_LENGTH} characters`);
  return trimmed;
}

function checkGrams(grams: number): number {
  if (typeof grams !== "number" || !Number.isFinite(grams) || grams <= 0)
    throw new Error(`Grams must be > 0, got ${grams}`);
  return grams;
}

function cleanLabel(label: string | null | undefined): string | null {
  const trimmed = label?.trim();
  return trimmed ? trimmed : null;
}

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export class PeopleService {
  constructor(
    private readonly db: () => Promise<SqlDatabase>,
    private readonly foods: Pick<FoodTableService, "getById" | "scale">
  ) {}

  // ---------------------------------------------------------------------------------------------
  // People

  async listPeople(): Promise<Person[]> {
    const db = await this.db();
    const rows = await db.getAll<PersonRow>("SELECT id, name, created_at FROM people ORDER BY created_at, name");
    return rows.map(toPerson);
  }

  async getPerson(id: string): Promise<Person | null> {
    const db = await this.db();
    const row = await db.getFirst<PersonRow>("SELECT id, name, created_at FROM people WHERE id = ?", [id]);
    return row ? toPerson(row) : null;
  }

  /** Creates a person with the default daily limits (CKD_DAILY_LIMITS). The first person becomes active. */
  async createPerson(name: string): Promise<Person> {
    const person: Person = { id: newId(), name: cleanName(name), createdAt: new Date().toISOString() };
    const db = await this.db();
    await db.transaction(async (tx) => {
      await tx.run("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)", [
        person.id,
        person.name,
        person.createdAt,
      ]);
      for (const key of LIMIT_KEYS) {
        await tx.run("INSERT INTO person_limits (person_id, nutrient, value) VALUES (?, ?, ?)", [
          person.id,
          key,
          CKD_DAILY_LIMITS[key],
        ]);
      }
      await tx.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", [ACTIVE_PERSON_KEY, person.id]);
    });
    return person;
  }

  async renamePerson(id: string, name: string): Promise<Person> {
    const clean = cleanName(name);
    const db = await this.db();
    const r = await db.run("UPDATE people SET name = ? WHERE id = ?", [clean, id]);
    if (r.changes === 0) throw new Error(`No person ${id}`);
    return (await this.getPerson(id))!;
  }

  /** Deletes the person, their limits and usual day. Clears the active person if it was them. No-op if absent. */
  async deletePerson(id: string): Promise<void> {
    const db = await this.db();
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM people WHERE id = ?", [id]);
      await tx.run("DELETE FROM settings WHERE key = ? AND value = ?", [ACTIVE_PERSON_KEY, id]);
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Active person

  /** The person the app is set to, or null (none chosen, or the stored id no longer exists). */
  async getActivePerson(): Promise<Person | null> {
    const db = await this.db();
    const row = await db.getFirst<PersonRow>(
      `SELECT p.id, p.name, p.created_at FROM settings s JOIN people p ON p.id = s.value WHERE s.key = ?`,
      [ACTIVE_PERSON_KEY]
    );
    return row ? toPerson(row) : null;
  }

  /** Sets (or with null, clears) the active person. Throws for an unknown id. */
  async setActivePerson(id: string | null): Promise<void> {
    const db = await this.db();
    if (id === null) {
      await db.run("DELETE FROM settings WHERE key = ?", [ACTIVE_PERSON_KEY]);
      return;
    }
    if (!(await this.getPerson(id))) throw new Error(`No person ${id}`);
    await db.run(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [ACTIVE_PERSON_KEY, id]
    );
  }

  // ---------------------------------------------------------------------------------------------
  // Daily limits (set by a nephrologist or renal dietitian; defaults are CKD_DAILY_LIMITS)

  /** The person's limits; a limit never stored falls back to CKD_DAILY_LIMITS. Throws for an unknown person. */
  async getLimits(personId: string): Promise<DailyLimits> {
    if (!(await this.getPerson(personId))) throw new Error(`No person ${personId}`);
    const db = await this.db();
    const rows = await db.getAll<{ nutrient: DailyLimitKey; value: number }>(
      "SELECT nutrient, value FROM person_limits WHERE person_id = ?",
      [personId]
    );
    const limits: DailyLimits = { ...CKD_DAILY_LIMITS };
    for (const r of rows) if (LIMIT_KEYS.includes(r.nutrient)) limits[r.nutrient] = r.value;
    return limits;
  }

  /** Sets some or all limits (units: DAILY_LIMIT_UNITS). Every value must be a finite number > 0. */
  async setLimits(personId: string, limits: Partial<DailyLimits>): Promise<DailyLimits> {
    const entries = Object.entries(limits) as [DailyLimitKey, number][];
    for (const [key, value] of entries) {
      if (!LIMIT_KEYS.includes(key)) throw new Error(`Unknown limit ${key}`);
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new Error(`Limit ${key} must be > 0, got ${value}`);
      }
    }
    if (!(await this.getPerson(personId))) throw new Error(`No person ${personId}`);
    const db = await this.db();
    await db.transaction(async (tx) => {
      for (const [key, value] of entries) {
        await tx.run(
          `INSERT INTO person_limits (person_id, nutrient, value) VALUES (?, ?, ?)
           ON CONFLICT(person_id, nutrient) DO UPDATE SET value = excluded.value`,
          [personId, key, value]
        );
      }
    });
    return this.getLimits(personId);
  }

  // ---------------------------------------------------------------------------------------------
  // Usual day (the standard-day baseline, D-042)

  async listUsualDay(personId: string): Promise<UsualDayItem[]> {
    const db = await this.db();
    const rows = await db.getAll<ItemRow>(
      "SELECT id, person_id, food_id, grams, label, sort FROM usual_day_items WHERE person_id = ? ORDER BY sort, id",
      [personId]
    );
    return rows.map(toItem);
  }

  /** Appends a food to the person's usual day. The food must exist in the food table. */
  async addUsualDayItem(
    personId: string,
    item: { foodId: string; grams: number; label?: string | null }
  ): Promise<UsualDayItem> {
    const grams = checkGrams(item.grams);
    if (!(await this.getPerson(personId))) throw new Error(`No person ${personId}`);
    if (!(await this.foods.getById(item.foodId))) throw new Error(`No food ${item.foodId} in the food table`);
    const db = await this.db();
    return db.transaction(async (tx) => {
      const last = await tx.getFirst<{ sort: number | null }>(
        "SELECT MAX(sort) AS sort FROM usual_day_items WHERE person_id = ?",
        [personId]
      );
      const row: ItemRow = {
        id: newId(),
        person_id: personId,
        food_id: item.foodId,
        grams,
        label: cleanLabel(item.label),
        sort: (last?.sort ?? -1) + 1,
      };
      await tx.run(
        "INSERT INTO usual_day_items (id, person_id, food_id, grams, label, sort) VALUES (?, ?, ?, ?, ?, ?)",
        [row.id, row.person_id, row.food_id, row.grams, row.label, row.sort]
      );
      return toItem(row);
    });
  }

  /** Changes the grams and/or label of one item. Throws if it does not exist. */
  async updateUsualDayItem(id: string, changes: { grams?: number; label?: string | null }): Promise<UsualDayItem> {
    const db = await this.db();
    const current = await db.getFirst<ItemRow>(
      "SELECT id, person_id, food_id, grams, label, sort FROM usual_day_items WHERE id = ?",
      [id]
    );
    if (!current) throw new Error(`No usual-day item ${id}`);
    const grams = changes.grams === undefined ? current.grams : checkGrams(changes.grams);
    const label = changes.label === undefined ? current.label : cleanLabel(changes.label);
    await db.run("UPDATE usual_day_items SET grams = ?, label = ? WHERE id = ?", [grams, label, id]);
    return toItem({ ...current, grams, label });
  }

  /** Removes one item. No-op if absent. */
  async removeUsualDayItem(id: string): Promise<void> {
    const db = await this.db();
    await db.run("DELETE FROM usual_day_items WHERE id = ?", [id]);
  }

  /** Puts the person's items in the given order. `orderedIds` must be exactly their item ids. */
  async reorderUsualDay(personId: string, orderedIds: readonly string[]): Promise<void> {
    const current = await this.listUsualDay(personId);
    const known = new Set(current.map((i) => i.id));
    if (
      orderedIds.length !== known.size ||
      !orderedIds.every((id) => known.has(id)) ||
      new Set(orderedIds).size !== known.size
    ) {
      throw new Error("Reorder must list each of the person's usual-day items exactly once");
    }
    const db = await this.db();
    await db.transaction(async (tx) => {
      for (const [sort, id] of orderedIds.entries()) {
        await tx.run("UPDATE usual_day_items SET sort = ? WHERE id = ?", [sort, id]);
      }
    });
  }

  /**
   * The person's standard day as DayAmounts for verdict.ts `fitsUsualDay`. Unknown propagates per
   * nutrient: if any item's value is unknown, or an item's food is missing from the table, the total
   * for that nutrient is null. An empty usual day is unknown too (null everywhere), not zero: nobody
   * eats nothing, and a zero baseline would make every portion look like it fits.
   */
  async usualDayTotals(personId: string): Promise<DayAmounts> {
    const items = await this.listUsualDay(personId);
    const totals: Record<keyof DayAmounts, number | null> = {
      calories: null,
      potassium_mg: null,
      phosphorus_mg: null,
      sodium_mg: null,
      protein_g: null,
    };
    if (items.length === 0) return totals;
    for (const f of DAY_FIELDS) totals[f] = 0;
    for (const item of items) {
      const food = await this.foods.getById(item.foodId);
      const amounts: DayAmounts = food
        ? dayAmountsOf(this.foods.scale(food, item.grams).nutrients)
        : { calories: null, potassium_mg: null, phosphorus_mg: null, sodium_mg: null, protein_g: null };
      for (const f of DAY_FIELDS) {
        const v = amounts[f];
        const t = totals[f];
        totals[f] = t === null || typeof v !== "number" ? null : t + v;
      }
    }
    return totals;
  }
}

export default new PeopleService(getUserDb, foodTableService);
