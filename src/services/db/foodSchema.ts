/**
 * Schema of the bundled, read-only food table `assets/db/foods-<FOOD_DATA_VERSION>.db` (D-039, D-044).
 * Shared by the build (scripts/build-food-table.ts), the service (src/services/foodTableService.ts)
 * and the tests, so column names and units are defined once.
 *
 * Every nutrient is per 100 g of the food as eaten, in the app's pinned units (CLAUDE.md "Units";
 * src/types/nutrition.ts): energy kcal; macros, fibre, sugar and water g; minerals mg except selenium
 * mcg; vitamins A and D in IU; K, B12 and folate mcg; C, E, B1, B2, B3 and B6 mg. The unit is part of
 * each column name. NULL means "not known" and must stay null all the way to the screen: never 0.
 */

/** Bump with every rebuild of the table; it is part of the asset file name (expo-sqlite never overwrites). */
export const FOOD_DATA_VERSION = "2026.10.1";
export const FOOD_DB_FILE_NAME = `foods-${FOOD_DATA_VERSION}.db`;
/** Table layout version, stored in meta; the service refuses a file it does not understand. */
export const FOOD_SCHEMA_VERSION = "1";

export type NutrientUnit = "kcal" | "g" | "mg" | "mcg" | "iu";

/** The per-100 g columns, in display order. `appField` is the matching path in `NutritionData`. */
export const NUTRIENT_COLUMNS = [
  { key: "kcal", unit: "kcal", appField: "calories" },
  { key: "protein_g", unit: "g", appField: "macros.protein" },
  { key: "carbs_g", unit: "g", appField: "macros.carbs" },
  { key: "fat_g", unit: "g", appField: "macros.fat" },
  { key: "fibre_g", unit: "g", appField: "macros.fiber" },
  { key: "sugar_g", unit: "g", appField: "macros.sugar" },
  { key: "water_g", unit: "g", appField: null },
  { key: "potassium_mg", unit: "mg", appField: "minerals.potassium" },
  { key: "phosphorus_mg", unit: "mg", appField: "minerals.phosphorus" },
  { key: "sodium_mg", unit: "mg", appField: "minerals.sodium" },
  { key: "calcium_mg", unit: "mg", appField: "minerals.calcium" },
  { key: "magnesium_mg", unit: "mg", appField: "minerals.magnesium" },
  { key: "iron_mg", unit: "mg", appField: "minerals.iron" },
  { key: "zinc_mg", unit: "mg", appField: "minerals.zinc" },
  { key: "selenium_mcg", unit: "mcg", appField: "minerals.selenium" },
  { key: "vitamin_a_iu", unit: "iu", appField: "vitamins.vitaminA" },
  { key: "vitamin_c_mg", unit: "mg", appField: "vitamins.vitaminC" },
  { key: "vitamin_d_iu", unit: "iu", appField: "vitamins.vitaminD" },
  { key: "vitamin_e_mg", unit: "mg", appField: "vitamins.vitaminE" },
  { key: "vitamin_k_mcg", unit: "mcg", appField: "vitamins.vitaminK" },
  { key: "thiamin_mg", unit: "mg", appField: "vitamins.vitaminB1" },
  { key: "riboflavin_mg", unit: "mg", appField: "vitamins.vitaminB2" },
  { key: "niacin_mg", unit: "mg", appField: "vitamins.vitaminB3" },
  { key: "vitamin_b6_mg", unit: "mg", appField: "vitamins.vitaminB6" },
  { key: "vitamin_b12_mcg", unit: "mcg", appField: "vitamins.vitaminB12" },
  { key: "folate_mcg", unit: "mcg", appField: "vitamins.folate" },
] as const satisfies readonly { key: string; unit: NutrientUnit; appField: string | null }[];

export type NutrientKey = (typeof NUTRIENT_COLUMNS)[number]["key"];
export const NUTRIENT_KEYS: readonly NutrientKey[] = NUTRIENT_COLUMNS.map((c) => c.key);

/** Per-100 g (or, after scaling, per-portion) amounts. null = unknown. */
export type Nutrients = Record<NutrientKey, number | null>;

/** Where a row's numbers come from. */
export type FoodSource = "fndds" | "indb" | "household";

/**
 * How far to trust a row's numbers (the screen's "verified / estimate" line reads this):
 * - reference: a national food-composition table, analysed or imputed by the publisher (FNDDS).
 * - uncurated: computed from ingredients by a third party without yield correction and not yet
 *   checked against a second source (INDB recipes, docs/research/sources/C-databases.md §A3).
 * - household: computed from the family's own weighed ingredients (data/household-recipes.yaml).
 */
export type DataQuality = "reference" | "uncurated" | "household";

/** Alias languages: English, Gujarati script, and Gujarati/Hindi written in Latin letters. */
export type AliasLang = "en" | "gu" | "gu-Latn";
export type AliasKind = "name" | "alias" | "transliteration";

/**
 * FTS5 tokenizer for `aliases_fts`. Trigram was chosen over unicode61 after testing both on the real
 * aliases (src/services/db/__tests__/ftsTokenizer-test.ts):
 * - unicode61 treats Gujarati vowel signs as separators, so ખીચડી is indexed as "ખ" + "ચડ". Prefix
 *   queries still find it, but with false positives: "ખીચ*" also matches ખાચર, "દા*" matches દહીં.
 * - unicode61 has nothing for a misspelling that is not itself an alias ("kichdi", "chappati") or for
 *   text inside a word; trigram matches any 3+ character substring in any script, and the query's
 *   trigrams ORed are the candidate set for misspellings, re-ranked by `matchAlias`.
 * - Cost: the trigram index is ~0.65 MB against ~0.13 MB. Queries under 3 characters use a prefix
 *   range on `aliases.norm` instead (trigram cannot match them).
 */
export const FTS_TOKENIZER = "trigram";

const nutrientColumnsSql = NUTRIENT_COLUMNS.map(
  (c) => `  ${c.key} REAL CHECK (${c.key} IS NULL OR ${c.key} >= 0)`
).join(",\n");

export const FOOD_TABLE_DDL = `
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE sources (
  source TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  licence TEXT NOT NULL,
  attribution TEXT NOT NULL,
  url TEXT NOT NULL,
  note TEXT
) WITHOUT ROWID;

CREATE TABLE foods (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_gu TEXT,
  source TEXT NOT NULL REFERENCES sources(source),
  source_id TEXT NOT NULL,
  licence TEXT NOT NULL,
  category TEXT,
  data_quality TEXT NOT NULL CHECK (data_quality IN ('reference', 'uncurated', 'household')),
${nutrientColumnsSql}
) WITHOUT ROWID;

CREATE TABLE portions (
  food_id TEXT NOT NULL REFERENCES foods(id),
  sort INTEGER NOT NULL,
  label_en TEXT NOT NULL,
  label_gu TEXT,
  grams REAL NOT NULL CHECK (grams > 0),
  PRIMARY KEY (food_id, sort)
) WITHOUT ROWID;

CREATE TABLE aliases (
  id INTEGER PRIMARY KEY,
  food_id TEXT NOT NULL REFERENCES foods(id),
  alias TEXT NOT NULL,
  norm TEXT NOT NULL,
  translit_key TEXT,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'gu', 'gu-Latn')),
  kind TEXT NOT NULL CHECK (kind IN ('name', 'alias', 'transliteration')),
  UNIQUE (food_id, norm)
);
CREATE INDEX aliases_norm ON aliases(norm);
CREATE INDEX aliases_translit_key ON aliases(translit_key) WHERE translit_key IS NOT NULL;

CREATE VIRTUAL TABLE aliases_fts USING fts5(
  norm,
  content = 'aliases',
  content_rowid = 'id',
  tokenize = '${FTS_TOKENIZER}'
);
`;
