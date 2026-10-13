/**
 * foodTableService against the real built table (assets/db/foods-<version>.db) through the node:sqlite
 * adapter: the SQL and ranking that run on device through expo-sqlite, minus the asset copy.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { FOOD_DATA_VERSION, FOOD_DB_FILE_NAME, NUTRIENT_KEYS } from "../db/foodSchema";
import { openNodeDatabase } from "../db/nodeSqlite";
import type { SqlDatabase } from "../db/types";
import { dayAmountsOf, FoodTableService, servingAmountsOf } from "../foodTableService";
import { fitsUsualDay, servingVerdict } from "../../utils/verdict";

jest.mock("../db/expoSqlite", () => ({ openBundledFoodDatabase: jest.fn(), openUserDatabase: jest.fn() }));

const DB_PATH = path.join(__dirname, "../../../assets/db", FOOD_DB_FILE_NAME);
const openTable = async (): Promise<SqlDatabase> => openNodeDatabase(DB_PATH, { readOnly: true });
const service = new FoodTableService(openTable);

const ids = async (query: string, lang: "en" | "gu" = "en", limit = 5) =>
  (await service.search(query, { lang, limit })).map((c) => c.id);

const ROTI_FNDDS = "fndds:2707713";
const ROTI_INDB = "indb:ASC096";
const KHICHDI = ["indb:BFP144", "indb:BFP554", "indb:ASC487"];

describe("the bundled asset", () => {
  test("foodTableAsset.ts requires the file named by FOOD_DATA_VERSION", () => {
    const source = readFileSync(path.join(__dirname, "../db/foodTableAsset.ts"), "utf8");
    expect(source).toContain(`require("../../../assets/db/${FOOD_DB_FILE_NAME}")`);
  });

  test("dataVersion() reads the table's meta and matches the file name", async () => {
    await expect(service.dataVersion()).resolves.toBe(FOOD_DATA_VERSION);
  });

  test("every reference food has K, P and Na; uncurated zeros are unknown; every portion is > 0 g", async () => {
    const db = await openTable();
    const missing = await db.getFirst<{ n: number }>(
      "SELECT count(*) AS n FROM foods WHERE data_quality = 'reference' AND (potassium_mg IS NULL OR phosphorus_mg IS NULL OR sodium_mg IS NULL)"
    );
    expect(missing?.n).toBe(0);
    // INDB stores "no data" as 0; the build turns a 0 headline nutrient into unknown, never a false low.
    const zeros = await db.getFirst<{ n: number }>(
      "SELECT count(*) AS n FROM foods WHERE data_quality = 'uncurated' AND (potassium_mg = 0 OR phosphorus_mg = 0 OR sodium_mg = 0)"
    );
    expect(zeros?.n).toBe(0);
    const bad = await db.getFirst<{ n: number }>("SELECT count(*) AS n FROM portions WHERE NOT grams > 0");
    expect(bad?.n).toBe(0);
  });
});

describe("search: Gujarati script", () => {
  test("a three-letter prefix finds khichdi", async () => {
    expect(await ids("ખીચ", "gu")).toEqual(expect.arrayContaining(KHICHDI));
  });

  test("the full word is an exact match", async () => {
    const [top] = await service.search("ખીચડી", { lang: "gu" });
    expect(KHICHDI).toContain(top.id);
    expect(top.matchKind).toBe("exact");
    expect(top.matchedAlias).toBe("ખીચડી");
  });

  test("one or two letters use the prefix range (too short for trigrams)", async () => {
    expect((await ids("દા", "gu"))[0]).toBe("fndds:2707427");
  });

  test("રોટલી finds both roti rows", async () => {
    expect(await ids("રોટલી", "gu")).toEqual(expect.arrayContaining([ROTI_FNDDS, ROTI_INDB]));
  });
});

describe("search: transliterations and misspellings", () => {
  test.each(["khichdi", "khichadi", "khichri", "kichdi", "khichdee"])("%p → khichdi", async (q) => {
    const top3 = await ids(q, "en", 3);
    expect(top3.sort()).toEqual([...KHICHDI].sort());
  });

  test.each(["rotli", "roti", "chapati", "chappati", "phulka"])("%p → both roti rows first", async (q) => {
    expect((await ids(q, "en", 2)).sort()).toEqual([ROTI_FNDDS, ROTI_INDB].sort());
  });

  test.each([
    ["dal", "fndds:2707427"],
    ["daal", "fndds:2707427"],
    ["thepla", "indb:OSR104"],
    ["dhokla", "indb:ASC474"],
    ["kadhi", "indb:ASC168"],
    ["shaak", "fndds:2710067"],
    ["bhaat", "indb:ASC113"],
  ])("%p → %p in the top 3", async (q, id) => {
    expect(await ids(q, "en", 3)).toContain(id);
  });

  test("a misspelling with no curated alias still finds the dish through trigram candidates", async () => {
    // "kitchdi" has no alias and a different transliteration key; INDB spells one row "khitchdi".
    const results = await service.search("kitchdi", { limit: 5 });
    expect(results.map((r) => r.id)).toContain("indb:BFP144");
    expect(results.every((r) => r.matchKind === "fuzzy")).toBe(true);
  });

  test("an alias without a food (undhiyu) returns nothing rather than a wrong dish", async () => {
    expect(await service.search("undhiyu")).toEqual([]);
  });
});

describe("search: ranking and safety", () => {
  test("an exact name ranks above longer names that start with it", async () => {
    const [top] = await service.search("paneer");
    expect(top.id).toBe("fndds:2705740");
  });

  test("results are sorted by score and respect the limit", async () => {
    const results = await service.search("rice", { limit: 7 });
    expect(results).toHaveLength(7);
    for (let i = 1; i < results.length; i++) expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
  });

  test("each candidate carries what the confirmation list needs", async () => {
    const [top] = await service.search("thepla");
    expect(top).toEqual({
      id: "indb:OSR104",
      nameEn: "Methi thepla",
      nameGu: "મેથીના થેપલા",
      source: "indb",
      dataQuality: "uncurated",
      matchedAlias: "thepla",
      matchKind: "exact",
      score: 1,
    });
  });

  test.each(['"', "*", "NEAR(a b)", "a OR b", 'dal" OR "x', "' ; DROP TABLE foods; --", "", "   "])(
    "FTS5 syntax in the query is plain text: %p",
    async (q) => {
      await expect(service.search(q)).resolves.toEqual(expect.any(Array));
    }
  );

  test("the app language nudges aliases in that language (transliterations count as Gujarati)", async () => {
    const pick = async (lang: "en" | "gu") =>
      (await service.search("khich", { lang })).find((r) => r.id === "indb:BFP144")!;
    const [gu, en] = [await pick("gu"), await pick("en")];
    expect(gu.matchedAlias).toBe("khichdi");
    expect(gu.score - en.score).toBeCloseTo(0.02, 5);
  });
});

describe("getById: per-100 g in app units", () => {
  test("FNDDS roti matches the source (K 196, P 158, Na 298 mg; kcal 299) with FNDDS portions", async () => {
    const roti = await service.getById(ROTI_FNDDS);
    expect(roti).not.toBeNull();
    expect(roti!.source).toBe("fndds");
    expect(roti!.licence).toBe("CC0-1.0");
    expect(roti!.dataQuality).toBe("reference");
    expect(roti!.nameGu).toBe("રોટલી");
    expect(roti!.per100g).toMatchObject({
      kcal: 299,
      potassium_mg: 196,
      phosphorus_mg: 158,
      sodium_mg: 298,
      protein_g: 7.85,
    });
    expect(roti!.portions.map((p) => p.grams)).toEqual(expect.arrayContaining([27, 40, 52]));
    expect(roti!.portions.some((p) => /quantity not specified/i.test(p.labelEn))).toBe(false);
  });

  test("vitamin A IU is computed from retinol and carotenoids (banana: 8/0.6 + 7/1.2 = 19.17 IU)", async () => {
    const banana = await service.getById("fndds:2709224");
    expect(banana!.per100g.vitamin_a_iu).toBeCloseTo(19.17, 2);
    expect(banana!.per100g.selenium_mcg).toBe(0);
  });

  test("INDB rows: fields the source lacks or defines differently are null, never 0", async () => {
    const roti = await service.getById(ROTI_INDB);
    expect(roti!.licence).toBe("unstated");
    expect(roti!.dataQuality).toBe("uncurated");
    expect(roti!.per100g.sugar_g).toBeNull(); // INDB reports free sugars, not total sugars
    expect(roti!.per100g.water_g).toBeNull();
    expect(roti!.per100g.vitamin_a_iu).toBeNull(); // µg with no stated retinol/carotenoid basis
    expect(roti!.per100g.vitamin_b12_mcg).toBeNull();
    expect(roti!.per100g.potassium_mg).toBeCloseTo(172.8, 1);
  });

  test("curated portions come first (dal katori 203 g from the FNDDS cup weight)", async () => {
    const dal = await service.getById("fndds:2707427");
    expect(dal!.portions[0]).toEqual({ labelEn: "1 katori (200 ml)", labelGu: "1 વાટકી (200 ml)", grams: 203 });
  });

  test("every nutrient key is present on a food", async () => {
    const roti = await service.getById(ROTI_FNDDS);
    expect(Object.keys(roti!.per100g).sort()).toEqual([...NUTRIENT_KEYS].sort());
  });

  test("an unknown id is null", async () => {
    await expect(service.getById("fndds:0")).resolves.toBeNull();
  });
});

describe("scale", () => {
  test("two medium rotli (80 g) of FNDDS roti", async () => {
    const roti = (await service.getById(ROTI_FNDDS))!;
    const { grams, nutrients } = service.scale(roti, 80);
    expect(grams).toBe(80);
    expect(nutrients.potassium_mg).toBeCloseTo(156.8, 5);
    expect(nutrients.phosphorus_mg).toBeCloseTo(126.4, 5);
    expect(nutrients.sodium_mg).toBeCloseTo(238.4, 5);
    expect(servingVerdict(servingAmountsOf(nutrients)).overall).toBe("medium");
  });

  test("unknown per-100 g values stay null after scaling, so the verdict is unknown, not low", async () => {
    const roti = (await service.getById(ROTI_INDB))!;
    const { nutrients } = service.scale(roti, 40);
    expect(nutrients.vitamin_a_iu).toBeNull();
    const withMissingK = { ...roti, per100g: { ...roti.per100g, potassium_mg: null } };
    const scaled = service.scale(withMissingK, 40).nutrients;
    expect(scaled.potassium_mg).toBeNull();
    expect(servingVerdict(servingAmountsOf(scaled)).overall).not.toBe("low");
  });

  test.each([null, undefined, Number.NaN, -5])("unusable grams %p make every value null", async (g) => {
    const roti = (await service.getById(ROTI_FNDDS))!;
    const scaled = service.scale(roti, g);
    expect(scaled.grams).toBeNull();
    expect(Object.values(scaled.nutrients).every((v) => v === null)).toBe(true);
  });

  test("dayAmountsOf feeds fitsUsualDay", async () => {
    const dal = (await service.getById("fndds:2707427"))!;
    const portion = dayAmountsOf(service.scale(dal, 203).nutrients);
    const fit = fitsUsualDay({ usual: { ...portion }, portion });
    expect(fit.potassium.total).toBeCloseTo(2 * 3.52 * 203, 5);
    expect(fit.potassium.status).toBe("within");
  });
});

describe("attribution", () => {
  test("one entry per source in the table, INDB marked with an unstated licence", async () => {
    const list = await service.attribution();
    expect(list.map((s) => s.source)).toEqual(["fndds", "indb"]);
    const indb = list.find((s) => s.source === "indb")!;
    expect(indb.licence).toBe("unstated");
    expect(indb.attribution).toContain("doi:10.1016/j.cdnut.2024.103790");
    expect(list.find((s) => s.source === "fndds")!.licence).toBe("CC0-1.0");
  });
});

describe("failures are thrown, and a failed open is retried", () => {
  test("open failure rejects every call until the opener succeeds", async () => {
    let fail = true;
    const flaky = new FoodTableService(async () => {
      if (fail) throw new Error("disk");
      return openTable();
    });
    await expect(flaky.search("dal")).rejects.toThrow("disk");
    await expect(flaky.getById(ROTI_FNDDS)).rejects.toThrow("disk");
    fail = false;
    await expect(flaky.getById(ROTI_FNDDS)).resolves.not.toBeNull();
  });

  test("a table with another schema version is refused", async () => {
    const wrong = new FoodTableService(async () => {
      const db = openNodeDatabase(":memory:");
      await db.exec(
        "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('schemaVersion', '999');"
      );
      return db;
    });
    await expect(wrong.dataVersion()).rejects.toThrow(/schema 999/);
  });
});
