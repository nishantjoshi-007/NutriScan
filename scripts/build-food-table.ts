/// <reference types="node" />
/**
 * Builds the bundled, read-only food table `assets/db/foods-<FOOD_DATA_VERSION>.db` (D-039, D-044).
 *
 *   npm run data:build -- [--downloads data/raw] [--out assets/db] [--date YYYY-MM-DD]
 *
 * Inputs (see data/SOURCES.md for URLs, sizes and hashes; the raw files are never committed):
 *   <downloads>/FoodData_Central_survey_food_json_2024-10-31.zip   USDA FNDDS 2021–2023, CC0
 *   <downloads>/INDB.xlsx                                         Indian Nutrient Databank recipes
 *   data/aliases.yaml, data/household-recipes.yaml                curated names and family recipes
 * IFCT 2017 is deliberately not an input: its terms forbid electronic reuse in a product.
 *
 * Downloads are untrusted: their SHA-256 must match the pinned hashes below, archives are read with a
 * capped in-process reader (scripts/lib/zip.ts), nothing in them is executed, and every value goes
 * through the unit mapping below before it reaches the table. Unknown values are NULL, never 0.
 *
 * After a rebuild: bump FOOD_DATA_VERSION in src/services/db/foodSchema.ts first (the file name is
 * versioned because expo-sqlite never overwrites an imported database), then update the require() in
 * src/services/db/foodTableAsset.ts.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  FOOD_DATA_VERSION,
  FOOD_DB_FILE_NAME,
  FOOD_SCHEMA_VERSION,
  FOOD_TABLE_DDL,
  FTS_TOKENIZER,
  NUTRIENT_KEYS,
  type AliasKind,
  type AliasLang,
  type DataQuality,
  type FoodSource,
  type NutrientKey,
  type Nutrients,
} from "../src/services/db/foodSchema";
import { normalizeSearchText, transliterationKey } from "../src/services/db/searchText";
import { recipePer100g, roundSig } from "./lib/household";
import { vitaminAIu, vitaminDIu } from "./lib/units";
import { readFirstSheet, type Cell } from "./lib/xlsx";
import { ZipReader } from "./lib/zip";

const ROOT = resolve(import.meta.dirname, "..");

const INPUTS = {
  fndds: {
    file: "FoodData_Central_survey_food_json_2024-10-31.zip",
    sha256: "dfb06ae7ddc397ccd570b91c14b75438ab2ba39f64f22d321f61d4a52a77f3eb",
    entry: "surveyDownload.json",
  },
  indb: {
    file: "INDB.xlsx",
    sha256: "65f91911de09ebdb4b80c4a3dc3ff372a35420e05444239d8df8a42e8b5b9ecf",
  },
} as const;

// -------------------------------------------------------------------------------------------------
// Sources and their attribution (shown on the settings screen through foodTableService.attribution())

interface SourceRow {
  source: FoodSource;
  name: string;
  version: string;
  licence: string;
  attribution: string;
  url: string;
  note: string | null;
}

const SOURCES: Record<FoodSource, SourceRow> = {
  fndds: {
    source: "fndds",
    name: "USDA Food and Nutrient Database for Dietary Studies (FNDDS) 2021–2023",
    version: "FoodData Central Survey (FNDDS) release 2024-10-31",
    licence: "CC0-1.0",
    attribution:
      "U.S. Department of Agriculture, Agricultural Research Service, Beltsville Human Nutrition Research " +
      "Center. FoodData Central: Food and Nutrient Database for Dietary Studies 2021–2023 (released " +
      "October 2024). fdc.nal.usda.gov. Public domain (CC0 1.0).",
    url: "https://fdc.nal.usda.gov/",
    note: "US foods as eaten; cooked grains and legumes assume US-style salting.",
  },
  indb: {
    source: "indb",
    name: "Indian Nutrient Databank (INDB)",
    version: "INDB.xlsx, GitHub lindsayjaacks/Indian-Nutrient-Databank-INDB- commit fbdb62b (2025-04-08)",
    licence: "unstated",
    attribution:
      "Vijayakumar A, Dubasi HB, Awasthi A, Jaacks LM. Development of an Indian Food Composition Database. " +
      "Current Developments in Nutrition 2024;8(7):103790. doi:10.1016/j.cdnut.2024.103790. " +
      "Data by Anuvaad Solutions and the University of Edinburgh.",
    url: "https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-",
    note:
      "No licence is stated for the data (the authors call it open-access). Recipe values are computed from " +
      "ingredients, mostly from the Indian Food Composition Tables 2017, without cooking-yield correction, " +
      "and have not been checked against a second source.",
  },
  household: {
    source: "household",
    name: "Household recipes",
    version: FOOD_DATA_VERSION,
    licence: "private",
    attribution: "Computed from the family's own weighed ingredients.",
    url: "data/household-recipes.yaml",
    note: null,
  },
};

const LICENCE: Record<FoodSource, string> = { fndds: "CC0-1.0", indb: "unstated", household: "private" };

// -------------------------------------------------------------------------------------------------
// Rows

interface FoodRow {
  id: string;
  nameEn: string;
  nameGu: string | null;
  source: FoodSource;
  sourceId: string;
  category: string | null;
  dataQuality: DataQuality;
  nutrients: Nutrients;
}

interface PortionRow {
  foodId: string;
  labelEn: string;
  labelGu: string | null;
  grams: number;
}

interface AliasRow {
  foodId: string;
  alias: string;
  lang: AliasLang;
  kind: AliasKind;
}

const emptyNutrients = (): Nutrients => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as Nutrients;

/** A usable amount or null: anything but a finite number ≥ 0 is unknown. */
function amount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

const sum = (...values: (number | null)[]): number | null =>
  values.some((v) => v === null) ? null : values.reduce<number>((a, b) => a + (b as number), 0);

// -------------------------------------------------------------------------------------------------
// USDA FNDDS

/**
 * FNDDS nutrient number → column. Every FNDDS unit is already the app's unit (µg = mcg) except
 * vitamins A and D, which are converted below. The unit is asserted, so a changed release fails loudly.
 */
const FNDDS_DIRECT: Partial<Record<NutrientKey, { number: string; unit: string }>> = {
  kcal: { number: "208", unit: "kcal" },
  protein_g: { number: "203", unit: "g" },
  carbs_g: { number: "205", unit: "g" }, // carbohydrate by difference
  fat_g: { number: "204", unit: "g" },
  fibre_g: { number: "291", unit: "g" }, // total dietary fibre
  sugar_g: { number: "269", unit: "g" }, // total sugars
  water_g: { number: "255", unit: "g" },
  potassium_mg: { number: "306", unit: "mg" },
  phosphorus_mg: { number: "305", unit: "mg" },
  sodium_mg: { number: "307", unit: "mg" },
  calcium_mg: { number: "301", unit: "mg" },
  magnesium_mg: { number: "304", unit: "mg" },
  iron_mg: { number: "303", unit: "mg" },
  zinc_mg: { number: "309", unit: "mg" },
  selenium_mcg: { number: "317", unit: "µg" },
  vitamin_c_mg: { number: "401", unit: "mg" },
  vitamin_e_mg: { number: "323", unit: "mg" }, // alpha-tocopherol
  vitamin_k_mcg: { number: "430", unit: "µg" }, // phylloquinone (K1)
  thiamin_mg: { number: "404", unit: "mg" },
  riboflavin_mg: { number: "405", unit: "mg" },
  niacin_mg: { number: "406", unit: "mg" },
  vitamin_b6_mg: { number: "415", unit: "mg" },
  vitamin_b12_mcg: { number: "418", unit: "µg" },
  folate_mcg: { number: "417", unit: "µg" }, // folate, total (food folate + folic acid), not DFE
};

/** Vitamin A IU inputs: retinol, beta-carotene, alpha-carotene, beta-cryptoxanthin (all µg). */
const FNDDS_VITAMIN_A = { retinol: "319", betaCarotene: "321", alphaCarotene: "322", cryptoxanthin: "334" };
const FNDDS_VITAMIN_D = "328"; // vitamin D (D2 + D3), µg

interface FnddsFood {
  fdcId: number;
  description: string;
  wweiaFoodCategory?: { wweiaFoodCategoryDescription?: string };
  foodNutrients?: { nutrient?: { number?: string; unitName?: string }; amount?: number }[];
  foodPortions?: { portionDescription?: string; gramWeight?: number; sequenceNumber?: number }[];
}

const MICRO = /^[µμ]g$/; // FDC writes the micro sign; accept the Greek mu too

function unitMatches(actual: string | undefined, expected: string): boolean {
  if (actual === undefined) return false;
  return expected === "µg" ? MICRO.test(actual) : actual.toLowerCase() === expected;
}

function readFndds(path: string): { foods: FoodRow[]; portions: PortionRow[]; skipped: string[] } {
  const zip = new ZipReader(path, 128 * 1024 * 1024);
  const json = JSON.parse(zip.readText(INPUTS.fndds.entry)) as { SurveyFoods?: FnddsFood[] };
  if (!Array.isArray(json.SurveyFoods)) throw new Error("FNDDS: SurveyFoods array missing");

  const foods: FoodRow[] = [];
  const portions: PortionRow[] = [];
  const skipped: string[] = [];
  for (const f of json.SurveyFoods) {
    if (!Number.isInteger(f.fdcId) || typeof f.description !== "string") throw new Error("FNDDS: malformed food");
    const byNumber = new Map<string, { amount: number | null; unit?: string }>();
    for (const n of f.foodNutrients ?? []) {
      if (n.nutrient?.number) byNumber.set(n.nutrient.number, { amount: amount(n.amount), unit: n.nutrient.unitName });
    }
    if (byNumber.size === 0) {
      skipped.push(`${f.fdcId} ${f.description} (no nutrient data)`);
      continue;
    }
    const get = (number: string, unit: string): number | null => {
      const n = byNumber.get(number);
      if (!n) return null;
      if (!unitMatches(n.unit, unit))
        throw new Error(`FNDDS ${f.fdcId}: nutrient ${number} in ${n.unit}, expected ${unit}`);
      return n.amount;
    };
    const nutrients = emptyNutrients();
    for (const [key, def] of Object.entries(FNDDS_DIRECT) as [NutrientKey, { number: string; unit: string }][]) {
      nutrients[key] = get(def.number, def.unit);
    }
    nutrients.vitamin_a_iu = vitaminAIu({
      retinol: get(FNDDS_VITAMIN_A.retinol, "µg"),
      betaCarotene: get(FNDDS_VITAMIN_A.betaCarotene, "µg"),
      alphaCarotene: get(FNDDS_VITAMIN_A.alphaCarotene, "µg"),
      cryptoxanthin: get(FNDDS_VITAMIN_A.cryptoxanthin, "µg"),
    });
    nutrients.vitamin_d_iu = vitaminDIu(get(FNDDS_VITAMIN_D, "µg"));

    const id = `fndds:${f.fdcId}`;
    foods.push({
      id,
      nameEn: f.description.trim(),
      nameGu: null,
      source: "fndds",
      sourceId: String(f.fdcId),
      category: f.wweiaFoodCategory?.wweiaFoodCategoryDescription?.trim() || null,
      dataQuality: "reference",
      nutrients,
    });
    const sorted = [...(f.foodPortions ?? [])].sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));
    for (const p of sorted) {
      const label = p.portionDescription?.trim();
      const grams = amount(p.gramWeight);
      // "Quantity not specified" is FNDDS's default for an unspecified amount, not a household measure.
      if (!label || grams === null || grams === 0 || /^quantity not specified$/i.test(label)) continue;
      portions.push({ foodId: id, labelEn: label, labelGu: null, grams });
    }
  }
  return { foods, portions, skipped };
}

// -------------------------------------------------------------------------------------------------
// INDB

/**
 * INDB column → column. INDB units are the app's (ug = mcg) except vitamin D. Not mapped, on purpose:
 * - sugar_g: INDB reports free sugars, not total sugars → null.
 * - water_g: not reported → null.
 * - vitamin_a_iu: `vita_ug` is µg of vitamin A activity with no stated retinol/carotenoid basis, so no
 *   IU factor is exact → null rather than a guessed conversion.
 * - vitamin_b12_mcg: not reported → null.
 * - vitamin_k_mcg: K1 only (vitk1_ug), the same definition as FNDDS (phylloquinone).
 */
const INDB_DIRECT: Partial<Record<NutrientKey, string>> = {
  kcal: "energy_kcal",
  protein_g: "protein_g",
  carbs_g: "carb_g",
  fat_g: "fat_g",
  fibre_g: "fibre_g",
  potassium_mg: "potassium_mg",
  phosphorus_mg: "phosphorus_mg",
  sodium_mg: "sodium_mg",
  calcium_mg: "calcium_mg",
  magnesium_mg: "magnesium_mg",
  iron_mg: "iron_mg",
  zinc_mg: "zinc_mg",
  selenium_mcg: "selenium_ug",
  vitamin_c_mg: "vitc_mg",
  vitamin_e_mg: "vite_mg",
  vitamin_k_mcg: "vitk1_ug",
  thiamin_mg: "vitb1_mg",
  riboflavin_mg: "vitb2_mg",
  niacin_mg: "vitb3_mg",
  vitamin_b6_mg: "vitb6_mg",
  folate_mcg: "folate_ug",
};

const INDB_ZERO_IS_UNKNOWN: NutrientKey[] = ["potassium_mg", "phosphorus_mg", "sodium_mg"];

function readIndb(path: string): { foods: FoodRow[]; portions: PortionRow[] } {
  const rows = readFirstSheet(path);
  const header = (rows[0] ?? []).map((h) => (typeof h === "string" ? h.trim() : ""));
  const col = (name: string): number => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`INDB: column ${name} missing`);
    return i;
  };
  const cell = (row: Cell[], name: string): Cell => row[col(name)] ?? null;
  const num = (row: Cell[], name: string): number | null => {
    const v = cell(row, name);
    return typeof v === "number" ? amount(v) : null; // "NA", blanks and text are unknown
  };

  const foods: FoodRow[] = [];
  const portions: PortionRow[] = [];
  for (const row of rows.slice(1)) {
    const code = cell(row, "food_code");
    const name = cell(row, "food_name");
    if (typeof code !== "string" || typeof name !== "string" || !/^[A-Z]{3}\d{3}$/.test(code.trim())) continue;
    const nutrients = emptyNutrients();
    for (const [key, column] of Object.entries(INDB_DIRECT) as [NutrientKey, string][]) {
      const v = num(row, column);
      nutrients[key] = v === null ? null : roundSig(v);
    }
    // INDB stores an ingredient with no data as 0, so a zero cannot be told from "not measured".
    // A false zero on a headline nutrient would read as "low" (CLAUDE.md: never default to safe), so
    // zeros in K, P and Na become unknown for this uncurated source. A real cooked dish is never 0.
    for (const key of INDB_ZERO_IS_UNKNOWN) if (nutrients[key] === 0) nutrients[key] = null;
    nutrients.vitamin_d_iu = vitaminDIu(sum(num(row, "vitd2_ug"), num(row, "vitd3_ug")));

    const id = `indb:${code.trim()}`;
    foods.push({
      id,
      nameEn: name.trim().replace(/\s+/g, " "),
      nameGu: null,
      source: "indb",
      sourceId: code.trim(),
      category: "Indian recipes",
      dataQuality: "uncurated",
      nutrients,
    });

    // INDB gives values per serving, not the serving weight; grams = 100 × per-serving kcal / per-100 g kcal.
    const unit = cell(row, "servings_unit");
    const kcal = num(row, "energy_kcal");
    const kcalServing = num(row, "unit_serving_energy_kcal");
    if (typeof unit === "string" && unit.trim() && kcal && kcalServing) {
      const grams = Math.round((1000 * kcalServing) / kcal) / 10;
      if (grams > 0) portions.push({ foodId: id, labelEn: `1 ${unit.trim()}`, labelGu: null, grams });
    }
  }
  return { foods, portions };
}

// -------------------------------------------------------------------------------------------------
// YAML

const foodId = z.string().regex(/^(fndds|indb|household):[A-Za-z0-9_-]+$/);
const words = z.array(z.string().trim().min(1)).default([]);
const aliasesSchema = z
  .object({ en: words, gu: words, translit: words })
  .strict()
  .default({ en: [], gu: [], translit: [] });
const portionSchema = z
  .object({
    label_en: z.string().trim().min(1),
    label_gu: z.string().trim().min(1).nullish(),
    grams: z.number().positive(),
    basis: z.string().optional(),
  })
  .strict();

const aliasesFileSchema = z
  .object({
    dishes: z.array(
      z
        .object({
          key: z.string().regex(/^[a-z0-9-]+$/),
          needs_native_check: z.boolean().default(true),
          note: z.string().optional(),
          foods: z.array(
            z
              .object({
                id: foodId,
                name_gu: z.string().trim().min(1).nullish(),
                portions: z.array(portionSchema).default([]),
              })
              .strict()
          ),
          aliases: aliasesSchema,
        })
        .strict()
    ),
  })
  .strict();

const householdFileSchema = z
  .object({
    recipes: z.array(
      z
        .object({
          key: z.string().regex(/^[a-z0-9-]+$/),
          draft: z.boolean().default(false),
          name_en: z.string().trim().min(1),
          name_gu: z.string().trim().min(1).nullish(),
          needs_native_check: z.boolean().default(true),
          weighed_on: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .nullish(),
          ingredients: z.array(z.object({ food_id: foodId, grams: z.number().positive() }).strict()).min(1),
          cooked_weight_g: z.number().positive().nullish(),
          portions: z.array(portionSchema).default([]),
          aliases: aliasesSchema,
          note: z.string().optional(),
        })
        .strict()
    ),
  })
  .strict();

function readYaml<T>(path: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(parseYaml(readFileSync(path, "utf8")));
  if (!parsed.success) throw new Error(`${path}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

// -------------------------------------------------------------------------------------------------
// Build

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function curatedAliases(foodIds: string[], aliases: z.infer<typeof aliasesSchema>): AliasRow[] {
  const out: AliasRow[] = [];
  for (const id of foodIds) {
    for (const a of aliases.translit) out.push({ foodId: id, alias: a, lang: "gu-Latn", kind: "transliteration" });
    for (const a of aliases.gu) out.push({ foodId: id, alias: a, lang: "gu", kind: "alias" });
    for (const a of aliases.en) out.push({ foodId: id, alias: a, lang: "en", kind: "alias" });
  }
  return out;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      downloads: { type: "string", default: join(ROOT, "data", "raw") },
      out: { type: "string", default: join(ROOT, "assets", "db") },
      date: { type: "string", default: localDate() },
    },
  });
  const downloads = resolve(values.downloads!);
  const outDir = resolve(values.out!);
  const buildDate = values.date!;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(buildDate)) throw new Error("--date must be YYYY-MM-DD");

  for (const input of Object.values(INPUTS)) {
    const path = join(downloads, input.file);
    if (!existsSync(path)) throw new Error(`Missing ${path}; download it as described in data/SOURCES.md`);
    const actual = sha256(path);
    if (actual !== input.sha256) {
      throw new Error(`${input.file}: SHA-256 ${actual} does not match the pinned ${input.sha256}`);
    }
  }

  const fndds = readFndds(join(downloads, INPUTS.fndds.file));
  const indb = readIndb(join(downloads, INPUTS.indb.file));
  const foods = new Map<string, FoodRow>();
  for (const f of [...fndds.foods, ...indb.foods]) {
    if (foods.has(f.id)) throw new Error(`Duplicate food id ${f.id}`);
    foods.set(f.id, f);
  }
  const sourcePortions = [...fndds.portions, ...indb.portions];
  const curatedPortions: PortionRow[] = [];
  const curated: AliasRow[] = [];

  // Household recipes first, so aliases.yaml may point at them.
  const household = readYaml(join(ROOT, "data", "household-recipes.yaml"), householdFileSchema);
  const drafts: string[] = [];
  let uncheckedGujarati = 0;
  for (const r of household.recipes) {
    if (r.draft) {
      drafts.push(r.key);
      continue;
    }
    const ingredients = r.ingredients.map((ing) => {
      const food = foods.get(ing.food_id);
      if (!food) throw new Error(`household-recipes.yaml ${r.key}: unknown ingredient ${ing.food_id}`);
      return { per100g: food.nutrients, grams: ing.grams };
    });
    const id = `household:${r.key}`;
    foods.set(id, {
      id,
      nameEn: r.name_en,
      nameGu: r.name_gu ?? null,
      source: "household",
      sourceId: r.key,
      category: "Household recipes",
      dataQuality: "household",
      nutrients: recipePer100g(ingredients, r.cooked_weight_g),
    });
    for (const p of r.portions)
      curatedPortions.push({ foodId: id, labelEn: p.label_en, labelGu: p.label_gu ?? null, grams: p.grams });
    curated.push(...curatedAliases([id], r.aliases));
    if (r.needs_native_check && (r.name_gu || r.aliases.gu.length > 0)) uncheckedGujarati++;
  }

  const aliasFile = readYaml(join(ROOT, "data", "aliases.yaml"), aliasesFileSchema);
  const unmapped: string[] = [];
  for (const dish of aliasFile.dishes) {
    if (dish.foods.length === 0) unmapped.push(dish.key);
    for (const f of dish.foods) {
      const food = foods.get(f.id);
      if (!food) throw new Error(`aliases.yaml ${dish.key}: unknown food id ${f.id}`);
      if (f.name_gu) {
        if (food.nameGu && food.nameGu !== f.name_gu) throw new Error(`aliases.yaml: two Gujarati names for ${f.id}`);
        food.nameGu = f.name_gu;
      }
      for (const p of f.portions)
        curatedPortions.push({ foodId: f.id, labelEn: p.label_en, labelGu: p.label_gu ?? null, grams: p.grams });
    }
    curated.push(
      ...curatedAliases(
        dish.foods.map((f) => f.id),
        dish.aliases
      )
    );
    if (dish.needs_native_check && (dish.aliases.gu.length > 0 || dish.foods.some((f) => f.name_gu)))
      uncheckedGujarati++;
  }

  // Curated aliases go first so they win the (food_id, norm) de-duplication over generated names.
  const generated: AliasRow[] = [];
  for (const f of foods.values()) {
    generated.push({ foodId: f.id, alias: f.nameEn, lang: "en", kind: "name" });
    if (f.nameGu) generated.push({ foodId: f.id, alias: f.nameGu, lang: "gu", kind: "name" });
  }

  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, FOOD_DB_FILE_NAME);
  const tmpPath = `${outPath}.tmp`;
  rmSync(tmpPath, { force: true });
  const db = new DatabaseSync(tmpPath);
  try {
    db.exec("PRAGMA journal_mode = DELETE; PRAGMA page_size = 4096;");
    db.exec(FOOD_TABLE_DDL);
    db.exec("BEGIN");

    const usedSources = new Set([...foods.values()].map((f) => f.source));
    const insertSource = db.prepare(
      "INSERT INTO sources (source, name, version, licence, attribution, url, note) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const s of Object.values(SOURCES)) {
      if (usedSources.has(s.source))
        insertSource.run(s.source, s.name, s.version, s.licence, s.attribution, s.url, s.note);
    }

    const insertFood = db.prepare(
      `INSERT INTO foods (id, name_en, name_gu, source, source_id, licence, category, data_quality, ${NUTRIENT_KEYS.join(", ")})
       VALUES (${new Array(8 + NUTRIENT_KEYS.length).fill("?").join(", ")})`
    );
    for (const f of foods.values()) {
      insertFood.run(
        f.id,
        f.nameEn,
        f.nameGu,
        f.source,
        f.sourceId,
        LICENCE[f.source],
        f.category,
        f.dataQuality,
        ...NUTRIENT_KEYS.map((k) => f.nutrients[k])
      );
    }

    const insertPortion = db.prepare(
      "INSERT INTO portions (food_id, sort, label_en, label_gu, grams) VALUES (?, ?, ?, ?, ?)"
    );
    const nextSort = new Map<string, number>();
    let portionCount = 0;
    for (const p of [...curatedPortions, ...sourcePortions]) {
      const sort = nextSort.get(p.foodId) ?? 0;
      nextSort.set(p.foodId, sort + 1);
      insertPortion.run(p.foodId, sort, p.labelEn, p.labelGu, p.grams);
      portionCount++;
    }

    const insertAlias = db.prepare(
      "INSERT OR IGNORE INTO aliases (food_id, alias, norm, translit_key, lang, kind) VALUES (?, ?, ?, ?, ?, ?)"
    );
    let aliasCount = 0;
    const aliasByKind = new Map<string, number>();
    for (const a of [...curated, ...generated]) {
      const norm = normalizeSearchText(a.alias);
      if (!norm) continue;
      const key = a.lang === "gu-Latn" ? transliterationKey(norm) : null;
      const r = insertAlias.run(a.foodId, a.alias.trim(), norm, key, a.lang, a.kind);
      if (Number(r.changes) > 0) {
        aliasCount++;
        aliasByKind.set(`${a.kind}/${a.lang}`, (aliasByKind.get(`${a.kind}/${a.lang}`) ?? 0) + 1);
      }
    }

    const counts: Record<string, number> = {};
    for (const f of foods.values()) counts[f.source] = (counts[f.source] ?? 0) + 1;
    const meta: Record<string, string> = {
      dataVersion: FOOD_DATA_VERSION,
      schemaVersion: FOOD_SCHEMA_VERSION,
      buildDate,
      ftsTokenizer: FTS_TOKENIZER,
      units:
        "per 100 g as eaten; kcal; g; minerals mg, selenium mcg; vitamins A and D IU; K, B12, folate mcg; C, E, B1, B2, B3, B6 mg",
      "source.fndds": SOURCES.fndds.version,
      "source.indb": SOURCES.indb.version,
      "count.foods": String(foods.size),
      "count.portions": String(portionCount),
      "count.aliases": String(aliasCount),
      "count.uncheckedGujarati": String(uncheckedGujarati),
    };
    for (const [source, n] of Object.entries(counts)) meta[`count.foods.${source}`] = String(n);
    const insertMeta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)");
    for (const [k, v] of Object.entries(meta)) insertMeta.run(k, v);

    db.exec("COMMIT");
    db.exec(
      "INSERT INTO aliases_fts(aliases_fts) VALUES ('rebuild'); INSERT INTO aliases_fts(aliases_fts) VALUES ('optimize');"
    );
    const check = db.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
    if (check.integrity_check !== "ok") throw new Error(`integrity_check: ${check.integrity_check}`);
    const fk = db.prepare("PRAGMA foreign_key_check").all();
    if (fk.length > 0) throw new Error(`foreign_key_check: ${JSON.stringify(fk.slice(0, 5))}`);
    db.exec("ANALYZE; VACUUM;");
    db.close();

    // Replace the previous table: only one versioned file is bundled.
    for (const name of readdirSync(outDir)) {
      if (/^foods-.+\.db$/.test(name) && name !== FOOD_DB_FILE_NAME) {
        rmSync(join(outDir, name));
        console.log(`removed stale ${name}`);
      }
    }
    renameSync(tmpPath, outPath);

    const size = statSync(outPath).size;
    console.log(`\n${FOOD_DB_FILE_NAME}  (${(size / 1024 / 1024).toFixed(2)} MB, ${size} bytes)`);
    console.log(
      `foods      ${foods.size}  (${Object.entries(counts)
        .map(([s, n]) => `${s} ${n}`)
        .join(", ")})`
    );
    console.log(`portions   ${portionCount}`);
    console.log(`aliases    ${aliasCount}  (${[...aliasByKind].map(([k, n]) => `${k} ${n}`).join(", ")})`);
    console.log(`skipped    ${fndds.skipped.length}: ${fndds.skipped.join("; ") || "none"}`);
    console.log(`drafts     ${drafts.length}: ${drafts.join(", ") || "none"} (household recipes not bundled)`);
    console.log(
      `unmapped   ${unmapped.length}: ${unmapped.join(", ") || "none"} (aliases.yaml dishes with no food yet)`
    );
    console.log(`Gujarati entries awaiting a native check: ${uncheckedGujarati}`);
  } catch (error) {
    if (db.isOpen) db.close();
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

main();
