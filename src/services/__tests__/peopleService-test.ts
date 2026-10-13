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

describe("people", () => {
  test("create, list, rename, delete", async () => {
    const ba = await people.createPerson("  Ba  ");
    const bapuji = await people.createPerson("Bapuji");
    expect(ba.name).toBe("Ba");
    expect((await people.listPeople()).map((p) => p.name)).toEqual(["Ba", "Bapuji"]);
    expect((await people.renamePerson(bapuji.id, "Dada")).name).toBe("Dada");
    await people.deletePerson(ba.id);
    expect((await people.listPeople()).map((p) => p.name)).toEqual(["Dada"]);
    await expect(people.deletePerson("nobody")).resolves.toBeUndefined();
  });

  test.each(["", "   ", "x".repeat(61)])("rejects the name %p", async (name) => {
    await expect(people.createPerson(name)).rejects.toThrow();
  });

  test("renaming someone who does not exist throws", async () => {
    await expect(people.renamePerson("nobody", "X")).rejects.toThrow(/No person/);
  });
});

describe("active person", () => {
  test("the first person becomes active; later ones do not", async () => {
    const ba = await people.createPerson("Ba");
    await people.createPerson("Bapuji");
    expect((await people.getActivePerson())?.id).toBe(ba.id);
  });

  test("set, clear, and unknown ids", async () => {
    const ba = await people.createPerson("Ba");
    const bapuji = await people.createPerson("Bapuji");
    await people.setActivePerson(bapuji.id);
    expect((await people.getActivePerson())?.id).toBe(bapuji.id);
    await people.setActivePerson(null);
    expect(await people.getActivePerson()).toBeNull();
    await expect(people.setActivePerson("nobody")).rejects.toThrow(/No person/);
    await people.setActivePerson(ba.id);
    expect((await people.getActivePerson())?.id).toBe(ba.id);
  });

  test("deleting the only (active) person clears it", async () => {
    const ba = await people.createPerson("Ba");
    await people.deletePerson(ba.id);
    expect(await people.getActivePerson()).toBeNull();
    const db = await userDb();
    expect(await db.getFirst("SELECT value FROM settings WHERE key = 'active_person'")).toBeNull();
  });

  test("deleting the active person makes the earliest remaining person active (created_at, then id)", async () => {
    const db = await userDb();
    const insert = (id: string, createdAt: string) =>
      db.run("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)", [id, id, createdAt]);
    await insert("zz-active", "2026-10-01T00:00:00Z");
    await insert("b-later", "2026-10-03T00:00:00Z");
    await insert("m-tied", "2026-10-02T00:00:00Z");
    await insert("c-tied", "2026-10-02T00:00:00Z");
    await people.setActivePerson("zz-active");

    await people.deletePerson("zz-active");
    expect((await people.getActivePerson())?.id).toBe("c-tied");
    await people.deletePerson("c-tied");
    expect((await people.getActivePerson())?.id).toBe("m-tied");
  });

  test("deleting someone who is not active leaves the active person alone", async () => {
    const ba = await people.createPerson("Ba");
    const bapuji = await people.createPerson("Bapuji");
    await people.deletePerson(bapuji.id);
    expect((await people.getActivePerson())?.id).toBe(ba.id);
    // With no active person set (an older state), deleting someone does not pick one.
    const dada = await people.createPerson("Dada");
    await people.setActivePerson(null);
    await people.deletePerson(dada.id);
    expect(await people.getActivePerson()).toBeNull();
  });
});

describe("limits", () => {
  test("a new person starts on CKD_DAILY_LIMITS, protein 40 g included", async () => {
    const ba = await people.createPerson("Ba");
    const limits = await people.getLimits(ba.id);
    expect(limits).toEqual(CKD_DAILY_LIMITS);
    expect(limits.protein).toBe(40);
    const db = await userDb();
    expect(
      (await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM person_limits WHERE person_id = ?", [ba.id]))?.n
    ).toBe(5);
  });

  test("set some limits; the rest keep their values", async () => {
    const ba = await people.createPerson("Ba");
    const limits = await people.setLimits(ba.id, { potassium: 1500, protein: 50 });
    expect(limits).toEqual({ ...CKD_DAILY_LIMITS, potassium: 1500, protein: 50 });
    expect(await people.getLimits(ba.id)).toEqual(limits);
  });

  test("a stored limit missing from the table falls back to the default", async () => {
    const ba = await people.createPerson("Ba");
    const db = await userDb();
    await db.run("DELETE FROM person_limits WHERE person_id = ? AND nutrient = 'sodium'", [ba.id]);
    expect((await people.getLimits(ba.id)).sodium).toBe(CKD_DAILY_LIMITS.sodium);
  });

  test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects %p", async (value) => {
    const ba = await people.createPerson("Ba");
    await expect(people.setLimits(ba.id, { sodium: value })).rejects.toThrow();
    expect((await people.getLimits(ba.id)).sodium).toBe(CKD_DAILY_LIMITS.sodium);
  });

  test("unknown person or nutrient throws", async () => {
    await expect(people.getLimits("nobody")).rejects.toThrow(/No person/);
    const ba = await people.createPerson("Ba");
    await expect(people.setLimits(ba.id, { oxalate: 5 } as never)).rejects.toThrow(/Unknown limit/);
  });

  test("deleting a person removes their limits", async () => {
    const ba = await people.createPerson("Ba");
    await people.deletePerson(ba.id);
    const db = await userDb();
    expect((await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM person_limits"))?.n).toBe(0);
  });
});

describe("usual day", () => {
  test("add, list in order, update, remove", async () => {
    const ba = await people.createPerson("Ba");
    const roti = await people.addUsualDayItem(ba.id, { foodId: ROTI, grams: 80, label: " 2 rotli at lunch " });
    const dal = await people.addUsualDayItem(ba.id, { foodId: DAL, grams: 203 });
    expect(roti.label).toBe("2 rotli at lunch");
    expect(dal.label).toBeNull();
    expect((await people.listUsualDay(ba.id)).map((i) => [i.foodId, i.sort])).toEqual([
      [ROTI, 0],
      [DAL, 1],
    ]);
    expect((await people.updateUsualDayItem(roti.id, { grams: 120 })).grams).toBe(120);
    expect((await people.updateUsualDayItem(roti.id, { label: "" })).label).toBeNull();
    await people.removeUsualDayItem(dal.id);
    expect((await people.listUsualDay(ba.id)).map((i) => i.id)).toEqual([roti.id]);
  });

  test("validation: grams, unknown food, unknown person", async () => {
    const ba = await people.createPerson("Ba");
    await expect(people.addUsualDayItem(ba.id, { foodId: ROTI, grams: 0 })).rejects.toThrow(/Grams/);
    await expect(people.addUsualDayItem(ba.id, { foodId: "fndds:0", grams: 10 })).rejects.toThrow(/No food/);
    await expect(people.addUsualDayItem("nobody", { foodId: ROTI, grams: 10 })).rejects.toThrow(/No person/);
    const item = await people.addUsualDayItem(ba.id, { foodId: ROTI, grams: 40 });
    await expect(people.updateUsualDayItem(item.id, { grams: -1 })).rejects.toThrow(/Grams/);
    await expect(people.updateUsualDayItem("nothing", { grams: 1 })).rejects.toThrow(/No usual-day item/);
  });

  test("items belong to one person; deleting the person removes them", async () => {
    const ba = await people.createPerson("Ba");
    const bapuji = await people.createPerson("Bapuji");
    await people.addUsualDayItem(ba.id, { foodId: ROTI, grams: 40 });
    await people.addUsualDayItem(bapuji.id, { foodId: DAL, grams: 100 });
    expect(await people.listUsualDay(ba.id)).toHaveLength(1);
    await people.deletePerson(ba.id);
    expect(await people.listUsualDay(ba.id)).toEqual([]);
    expect(await people.listUsualDay(bapuji.id)).toHaveLength(1);
  });
});

describe("usualDayTotals", () => {
  test("sums the items' scaled amounts (80 g roti + 203 g dal)", async () => {
    const ba = await people.createPerson("Ba");
    await people.addUsualDayItem(ba.id, { foodId: ROTI, grams: 80 });
    await people.addUsualDayItem(ba.id, { foodId: DAL, grams: 203 });
    const totals = await people.usualDayTotals(ba.id);
    expect(totals.potassium_mg).toBeCloseTo(196 * 0.8 + 352 * 2.03, 6);
    expect(totals.phosphorus_mg).toBeCloseTo(158 * 0.8 + 172 * 2.03, 6);
    expect(totals.sodium_mg).toBeCloseTo(298 * 0.8 + 309 * 2.03, 6);
    expect(totals.calories).toBeGreaterThan(0);
    expect(totals.protein_g).toBeGreaterThan(0);

    const fit = fitsUsualDay({ usual: totals, portion: { ...totals } }, await people.getLimits(ba.id));
    expect(fit.potassium.status).toBe("within");
  });

  test("an empty usual day is unknown everywhere, never zero", async () => {
    const ba = await people.createPerson("Ba");
    expect(await people.usualDayTotals(ba.id)).toEqual({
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
    const ba = await service.createPerson("Ba");
    await service.addUsualDayItem(ba.id, { foodId: ROTI, grams: 40 });
    await service.addUsualDayItem(ba.id, { foodId: "test:no-k", grams: 40 });
    const totals = await service.usualDayTotals(ba.id);
    expect(totals.potassium_mg).toBeNull();
    expect(totals.sodium_mg).toBeCloseTo(298 * 0.8, 6);
  });

  test("an item whose food left the table makes every total unknown", async () => {
    const ba = await people.createPerson("Ba");
    await people.addUsualDayItem(ba.id, { foodId: ROTI, grams: 40 });
    const db = await userDb();
    await db.run("UPDATE usual_day_items SET food_id = 'fndds:0'");
    const totals = await people.usualDayTotals(ba.id);
    expect(Object.values(totals).every((v) => v === null)).toBe(true);
  });

  test("totals never treat a null nutrient as 0 (all keys checked)", async () => {
    const empty = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as Nutrients;
    const ghost: Food = { ...(await foods.getById(ROTI))!, id: "test:ghost", per100g: empty };
    const service = new PeopleService(userDb, { getById: async () => ghost, scale: foods.scale.bind(foods) });
    const ba = await service.createPerson("Ba");
    await service.addUsualDayItem(ba.id, { foodId: "test:ghost", grams: 100 });
    expect(Object.values(await service.usualDayTotals(ba.id)).every((v) => v === null)).toBe(true);
  });
});

test("storage failures are thrown, not swallowed (D-037)", async () => {
  const broken = new PeopleService(async () => {
    throw new Error("disk full");
  }, foods);
  await expect(broken.listPeople()).rejects.toThrow("disk full");
  await expect(broken.usualDayTotals("p")).rejects.toThrow("disk full");
});
