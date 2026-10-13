/**
 * peopleService on an in-memory user.db (node:sqlite) with the real food table for usual-day totals.
 */
import path from "node:path";
import { CKD_DAILY_LIMITS } from "../../constants/ckdLimits";
import { FOOD_DB_FILE_NAME, NUTRIENT_KEYS, type Nutrients } from "../db/foodSchema";
import { openNodeDatabase } from "../db/nodeSqlite";
import type { SqlDatabase } from "../db/types";
import { FoodTableService, type Food } from "../foodTableService";
import { PeopleService } from "../peopleService";
import { createUserDbProvider } from "../userDb";
import { fitsUsualDay } from "../../utils/verdict";

jest.mock("../db/expoSqlite", () => ({ openBundledFoodDatabase: jest.fn(), openUserDatabase: jest.fn() }));

const foods = new FoodTableService(async () =>
  openNodeDatabase(path.join(__dirname, "../../../assets/db", FOOD_DB_FILE_NAME), { readOnly: true })
);

function memoryUserDb(): () => Promise<SqlDatabase> {
  return createUserDbProvider(async () => {
    const db = openNodeDatabase(":memory:");
    await db.exec("PRAGMA foreign_keys = ON");
    return db;
  });
}

let people: PeopleService;
let userDb: () => Promise<SqlDatabase>;

beforeEach(() => {
  userDb = memoryUserDb();
  people = new PeopleService(userDb, foods);
});

const ROTI = "fndds:2707713"; // K 196, P 158, Na 298 mg, protein 7.85 g, 299 kcal per 100 g
const DAL = "fndds:2707427"; // K 352, P 172, Na 309 mg

const activeId = async (db: SqlDatabase) =>
  (await db.getFirst<{ value: string }>("SELECT value FROM settings WHERE key = 'active_person'"))?.value ?? null;
const peopleCount = async (db: SqlDatabase) =>
  (await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM people"))?.n ?? 0;

describe("ensurePerson (one person, D-059)", () => {
  test("an empty database gets one person, made active, on the default limits", async () => {
    const person = await people.ensurePerson();
    const db = await userDb();
    expect(person.name.trim()).not.toBe("");
    expect(await peopleCount(db)).toBe(1);
    expect(await activeId(db)).toBe(person.id);
    expect(
      (await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM person_limits WHERE person_id = ?", [person.id]))?.n
    ).toBe(5);
  });

  test("idempotent: later calls return the same person and create nobody", async () => {
    const first = await people.ensurePerson();
    expect(await people.ensurePerson()).toEqual(first);
    // A fresh service on the same database (the next launch) finds the same row.
    expect(await new PeopleService(userDb, foods).ensurePerson()).toEqual(first);
    expect(await peopleCount(await userDb())).toBe(1);
  });

  test("concurrent first calls create one person", async () => {
    const [a, b, c] = await Promise.all([people.ensurePerson(), people.getLimits(), people.listUsualDay()]);
    expect(a.id).toBeTruthy();
    expect(b).toEqual(CKD_DAILY_LIMITS);
    expect(c).toEqual([]);
    expect(await peopleCount(await userDb())).toBe(1);
  });

  test("keeps the active person when one is set", async () => {
    const db = await userDb();
    await db.run("INSERT INTO people (id, name, created_at) VALUES ('early', 'Ba', '2026-10-01T00:00:00Z')");
    await db.run("INSERT INTO people (id, name, created_at) VALUES ('chosen', 'Bapuji', '2026-10-02T00:00:00Z')");
    await db.run("INSERT INTO settings (key, value) VALUES ('active_person', 'chosen')");
    expect((await people.ensurePerson()).id).toBe("chosen");
    expect(await activeId(db)).toBe("chosen");
  });

  test("several people and none active: the earliest (created_at, then id) wins, the others are untouched", async () => {
    const db = await userDb();
    const insert = (id: string, createdAt: string) =>
      db.run("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)", [id, id, createdAt]);
    await insert("b-later", "2026-10-03T00:00:00Z");
    await insert("m-tied", "2026-10-02T00:00:00Z");
    await insert("c-tied", "2026-10-02T00:00:00Z");
    await db.run("INSERT INTO person_limits (person_id, nutrient, value) VALUES ('b-later', 'sodium', 1800)");
    await db.run(
      "INSERT INTO usual_day_items (id, person_id, food_id, grams, label, sort) VALUES ('i1', 'b-later', ?, 40, NULL, 0)",
      [ROTI]
    );
    const before = await db.getAll("SELECT * FROM people ORDER BY id");

    expect((await people.ensurePerson()).id).toBe("c-tied");
    expect(await activeId(db)).toBe("c-tied");
    expect(await db.getAll("SELECT * FROM people ORDER BY id")).toEqual(before);
    expect(await db.getAll("SELECT person_id, nutrient, value FROM person_limits")).toEqual([
      { person_id: "b-later", nutrient: "sodium", value: 1800 },
    ]);
    expect(await db.getAll("SELECT id, person_id FROM usual_day_items")).toEqual([{ id: "i1", person_id: "b-later" }]);
    // The earliest person has no stored limits and no usual day: defaults and an empty day.
    expect(await people.getLimits()).toEqual(CKD_DAILY_LIMITS);
    expect(await people.listUsualDay()).toEqual([]);
  });

  test("an active id that no longer exists falls back to the earliest person", async () => {
    const db = await userDb();
    await db.run("INSERT INTO people (id, name, created_at) VALUES ('p1', 'Ba', '2026-10-01T00:00:00Z')");
    await db.run("INSERT INTO settings (key, value) VALUES ('active_person', 'gone')");
    expect((await people.ensurePerson()).id).toBe("p1");
    expect(await activeId(db)).toBe("p1");
  });

  test("a failure is not cached: the next call tries again", async () => {
    let fail = true;
    const flaky = new PeopleService(async () => {
      if (fail) throw new Error("disk busy");
      return userDb();
    }, foods);
    await expect(flaky.ensurePerson()).rejects.toThrow("disk busy");
    fail = false;
    await expect(flaky.ensurePerson()).resolves.toMatchObject({ id: expect.any(String) });
  });
});

describe("limits", () => {
  test("start on CKD_DAILY_LIMITS, protein 40 g included", async () => {
    const limits = await people.getLimits();
    expect(limits).toEqual(CKD_DAILY_LIMITS);
    expect(limits.protein).toBe(40);
  });

  test("set some limits; the rest keep their values", async () => {
    const limits = await people.setLimits({ potassium: 1500, protein: 50 });
    expect(limits).toEqual({ ...CKD_DAILY_LIMITS, potassium: 1500, protein: 50 });
    expect(await people.getLimits()).toEqual(limits);
    // Stored against the one person.
    const me = await people.ensurePerson();
    const db = await userDb();
    expect(
      (
        await db.getFirst<{ value: number }>(
          "SELECT value FROM person_limits WHERE person_id = ? AND nutrient = 'potassium'",
          [me.id]
        )
      )?.value
    ).toBe(1500);
  });

  test("a stored limit missing from the table falls back to the default", async () => {
    const me = await people.ensurePerson();
    const db = await userDb();
    await db.run("DELETE FROM person_limits WHERE person_id = ? AND nutrient = 'sodium'", [me.id]);
    expect((await people.getLimits()).sodium).toBe(CKD_DAILY_LIMITS.sodium);
  });

  test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects %p", async (value) => {
    await expect(people.setLimits({ sodium: value })).rejects.toThrow();
    expect((await people.getLimits()).sodium).toBe(CKD_DAILY_LIMITS.sodium);
  });

  test("an unknown nutrient throws", async () => {
    await expect(people.setLimits({ oxalate: 5 } as never)).rejects.toThrow(/Unknown limit/);
  });
});

describe("usual day", () => {
  test("add, list in order, update, remove", async () => {
    const roti = await people.addUsualDayItem({ foodId: ROTI, grams: 80, label: " 2 rotli at lunch " });
    const dal = await people.addUsualDayItem({ foodId: DAL, grams: 203 });
    expect(roti.label).toBe("2 rotli at lunch");
    expect(dal.label).toBeNull();
    expect((await people.listUsualDay()).map((i) => [i.foodId, i.sort])).toEqual([
      [ROTI, 0],
      [DAL, 1],
    ]);
    expect((await people.updateUsualDayItem(roti.id, { grams: 120 })).grams).toBe(120);
    expect((await people.updateUsualDayItem(roti.id, { label: "" })).label).toBeNull();
    await people.removeUsualDayItem(dal.id);
    expect((await people.listUsualDay()).map((i) => i.id)).toEqual([roti.id]);
  });

  test("validation: grams, unknown food, unknown item", async () => {
    await expect(people.addUsualDayItem({ foodId: ROTI, grams: 0 })).rejects.toThrow(/Grams/);
    await expect(people.addUsualDayItem({ foodId: "fndds:0", grams: 10 })).rejects.toThrow(/No food/);
    const item = await people.addUsualDayItem({ foodId: ROTI, grams: 40 });
    await expect(people.updateUsualDayItem(item.id, { grams: -1 })).rejects.toThrow(/Grams/);
    await expect(people.updateUsualDayItem("nothing", { grams: 1 })).rejects.toThrow(/No usual-day item/);
  });

  test("another person's items (from before D-059) are neither listed, changed nor removed", async () => {
    const me = await people.ensurePerson();
    const db = await userDb();
    await db.run("INSERT INTO people (id, name, created_at) VALUES ('other', 'Bapuji', '2026-01-01T00:00:00Z')");
    await db.run(
      "INSERT INTO usual_day_items (id, person_id, food_id, grams, label, sort) VALUES ('theirs', 'other', ?, 100, NULL, 0)",
      [DAL]
    );
    await people.addUsualDayItem({ foodId: ROTI, grams: 40 });
    expect((await people.listUsualDay()).map((i) => i.personId)).toEqual([me.id]);
    await expect(people.updateUsualDayItem("theirs", { grams: 1 })).rejects.toThrow(/No usual-day item/);
    await people.removeUsualDayItem("theirs");
    expect(await db.getFirst("SELECT id, grams FROM usual_day_items WHERE id = 'theirs'")).toEqual({
      id: "theirs",
      grams: 100,
    });
  });
});

describe("usualDayTotals", () => {
  test("sums the items' scaled amounts (80 g roti + 203 g dal)", async () => {
    await people.addUsualDayItem({ foodId: ROTI, grams: 80 });
    await people.addUsualDayItem({ foodId: DAL, grams: 203 });
    const totals = await people.usualDayTotals();
    expect(totals.potassium_mg).toBeCloseTo(196 * 0.8 + 352 * 2.03, 6);
    expect(totals.phosphorus_mg).toBeCloseTo(158 * 0.8 + 172 * 2.03, 6);
    expect(totals.sodium_mg).toBeCloseTo(298 * 0.8 + 309 * 2.03, 6);
    expect(totals.calories).toBeGreaterThan(0);
    expect(totals.protein_g).toBeGreaterThan(0);

    const fit = fitsUsualDay({ usual: totals, portion: { ...totals } }, await people.getLimits());
    expect(fit.potassium.status).toBe("within");
  });

  test("an empty usual day is unknown everywhere, never zero", async () => {
    expect(await people.usualDayTotals()).toEqual({
      calories: null,
      potassium_mg: null,
      phosphorus_mg: null,
      sodium_mg: null,
      protein_g: null,
    });
  });

  test("one unknown value makes that nutrient's total unknown; the others still add up", async () => {
    const roti = (await foods.getById(ROTI))!;
    const noPotassium: Food = { ...roti, id: "test:no-k", per100g: { ...roti.per100g, potassium_mg: null } };
    const stub = {
      getById: async (id: string) => (id === "test:no-k" ? noPotassium : foods.getById(id)),
      scale: foods.scale.bind(foods),
    };
    const service = new PeopleService(userDb, stub);
    await service.addUsualDayItem({ foodId: ROTI, grams: 40 });
    await service.addUsualDayItem({ foodId: "test:no-k", grams: 40 });
    const totals = await service.usualDayTotals();
    expect(totals.potassium_mg).toBeNull();
    expect(totals.sodium_mg).toBeCloseTo(298 * 0.8, 6);
  });

  test("an item whose food left the table makes every total unknown", async () => {
    await people.addUsualDayItem({ foodId: ROTI, grams: 40 });
    const db = await userDb();
    await db.run("UPDATE usual_day_items SET food_id = 'fndds:0'");
    const totals = await people.usualDayTotals();
    expect(Object.values(totals).every((v) => v === null)).toBe(true);
  });

  test("totals never treat a null nutrient as 0 (all keys checked)", async () => {
    const empty = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as Nutrients;
    const ghost: Food = { ...(await foods.getById(ROTI))!, id: "test:ghost", per100g: empty };
    const service = new PeopleService(userDb, { getById: async () => ghost, scale: foods.scale.bind(foods) });
    await service.addUsualDayItem({ foodId: "test:ghost", grams: 100 });
    expect(Object.values(await service.usualDayTotals()).every((v) => v === null)).toBe(true);
  });
});

test("storage failures are thrown, not swallowed (D-037)", async () => {
  const broken = new PeopleService(async () => {
    throw new Error("disk full");
  }, foods);
  await expect(broken.ensurePerson()).rejects.toThrow("disk full");
  await expect(broken.getLimits()).rejects.toThrow("disk full");
  await expect(broken.usualDayTotals()).rejects.toThrow("disk full");
});
