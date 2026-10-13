/**
 * The one person's daily limits and usual day (D-042), stored in user.db (src/services/userDb.ts).
 * Replaces the food log's role: "does this fit today" is the item on top of the standard day.
 *
 * The app is for exactly one person (D-059). user.db keeps its `people` table and the per-person
 * columns (no schema deletion, no destructive data action on devices); `ensurePerson()` picks or
 * creates the row everything else hangs off, so no public method takes a person id.
 *
 * Services never confirm or alert: remove just removes (the screen confirms first). Every read and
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

/**
 * Name of the row ensurePerson() creates. The table requires a non-empty name; the app never shows
 * it (D-059).
 */
const PLACEHOLDER_NAME = "Me";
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
  /** In-flight ensurePerson(), so concurrent first calls share one result (never cached on failure). */
  private ensuring: Promise<Person> | null = null;

  constructor(
    private readonly db: () => Promise<SqlDatabase>,
    private readonly foods: Pick<FoodTableService, "getById" | "scale">
  ) {}

  // ---------------------------------------------------------------------------------------------
  // The one person (D-059)

  /**
   * The person the app is for. Idempotent: the active person if one is set and exists; otherwise
   * the earliest existing person (created_at, then id) becomes active, the others left untouched;
   * otherwise one row is created with the default limits (CKD_DAILY_LIMITS) and made active.
   */
  ensurePerson(): Promise<Person> {
    if (!this.ensuring) {
      const pending = this.resolvePerson();
      this.ensuring = pending;
      const clear = () => {
        if (this.ensuring === pending) this.ensuring = null;
      };
      pending.then(clear, clear);
    }
    return this.ensuring;
  }

  private async resolvePerson(): Promise<Person> {
    const db = await this.db();
    return db.transaction(async (tx) => {
      const active = await tx.getFirst<PersonRow>(
        "SELECT p.id, p.name, p.created_at FROM settings s JOIN people p ON p.id = s.value WHERE s.key = ?",
        [ACTIVE_PERSON_KEY]
      );
      if (active) return toPerson(active);

      let row = await tx.getFirst<PersonRow>("SELECT id, name, created_at FROM people ORDER BY created_at, id LIMIT 1");
      if (!row) {
        row = { id: newId(), name: PLACEHOLDER_NAME, created_at: new Date().toISOString() };
        await tx.run("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)", [row.id, row.name, row.created_at]);
        for (const key of LIMIT_KEYS) {
          await tx.run("INSERT INTO person_limits (person_id, nutrient, value) VALUES (?, ?, ?)", [
            row.id,
            key,
            CKD_DAILY_LIMITS[key],
          ]);
        }
      }
      await tx.run(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [ACTIVE_PERSON_KEY, row.id]
      );
      return toPerson(row);
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Daily limits (set by a nephrologist or renal dietitian; defaults are CKD_DAILY_LIMITS)

  /** The daily limits; a limit never stored falls back to CKD_DAILY_LIMITS. */
  async getLimits(): Promise<DailyLimits> {
    const person = await this.ensurePerson();
    const db = await this.db();
    const rows = await db.getAll<{ nutrient: DailyLimitKey; value: number }>(
      "SELECT nutrient, value FROM person_limits WHERE person_id = ?",
      [person.id]
    );
    const limits: DailyLimits = { ...CKD_DAILY_LIMITS };
    for (const r of rows) if (LIMIT_KEYS.includes(r.nutrient)) limits[r.nutrient] = r.value;
    return limits;
  }

  /** Sets some or all limits (units: DAILY_LIMIT_UNITS). Every value must be a finite number > 0. */
  async setLimits(limits: Partial<DailyLimits>): Promise<DailyLimits> {
    const entries = Object.entries(limits) as [DailyLimitKey, number][];
    for (const [key, value] of entries) {
      if (!LIMIT_KEYS.includes(key)) throw new Error(`Unknown limit ${key}`);
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new Error(`Limit ${key} must be > 0, got ${value}`);
      }
    }
    const person = await this.ensurePerson();
    const db = await this.db();
    await db.transaction(async (tx) => {
      for (const [key, value] of entries) {
        await tx.run(
          `INSERT INTO person_limits (person_id, nutrient, value) VALUES (?, ?, ?)
           ON CONFLICT(person_id, nutrient) DO UPDATE SET value = excluded.value`,
          [person.id, key, value]
        );
      }
    });
    return this.getLimits();
  }

  // ---------------------------------------------------------------------------------------------
  // Usual day (the standard-day baseline, D-042)

  async listUsualDay(): Promise<UsualDayItem[]> {
    const person = await this.ensurePerson();
    const db = await this.db();
    const rows = await db.getAll<ItemRow>(
      "SELECT id, person_id, food_id, grams, label, sort FROM usual_day_items WHERE person_id = ? ORDER BY sort, id",
      [person.id]
    );
    return rows.map(toItem);
  }

  /** Appends a food to the usual day. The food must exist in the food table. */
  async addUsualDayItem(item: { foodId: string; grams: number; label?: string | null }): Promise<UsualDayItem> {
    const grams = checkGrams(item.grams);
    if (!(await this.foods.getById(item.foodId))) throw new Error(`No food ${item.foodId} in the food table`);
    const person = await this.ensurePerson();
    const db = await this.db();
    return db.transaction(async (tx) => {
      const last = await tx.getFirst<{ sort: number | null }>(
        "SELECT MAX(sort) AS sort FROM usual_day_items WHERE person_id = ?",
        [person.id]
      );
      const row: ItemRow = {
        id: newId(),
        person_id: person.id,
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

  /** Changes the grams and/or label of one item of the usual day. Throws if it does not exist. */
  async updateUsualDayItem(id: string, changes: { grams?: number; label?: string | null }): Promise<UsualDayItem> {
    const person = await this.ensurePerson();
    const db = await this.db();
    const current = await db.getFirst<ItemRow>(
      "SELECT id, person_id, food_id, grams, label, sort FROM usual_day_items WHERE id = ? AND person_id = ?",
      [id, person.id]
    );
    if (!current) throw new Error(`No usual-day item ${id}`);
    const grams = changes.grams === undefined ? current.grams : checkGrams(changes.grams);
    const label = changes.label === undefined ? current.label : cleanLabel(changes.label);
    await db.run("UPDATE usual_day_items SET grams = ?, label = ? WHERE id = ?", [grams, label, id]);
    return toItem({ ...current, grams, label });
  }

  /** Removes one item of the usual day. No-op if absent. */
  async removeUsualDayItem(id: string): Promise<void> {
    const person = await this.ensurePerson();
    const db = await this.db();
    await db.run("DELETE FROM usual_day_items WHERE id = ? AND person_id = ?", [id, person.id]);
  }

  /**
   * The standard day as DayAmounts for verdict.ts `fitsUsualDay`. Unknown propagates per nutrient:
   * if any item's value is unknown, or an item's food is missing from the table, the total for that
   * nutrient is null. An empty usual day is unknown too (null everywhere), not zero: nobody eats
   * nothing, and a zero baseline would make every portion look like it fits.
   */
  async usualDayTotals(): Promise<DayAmounts> {
    const items = await this.listUsualDay();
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
