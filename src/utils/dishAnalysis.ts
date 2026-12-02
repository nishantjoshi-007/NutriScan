/**
 * Shared arithmetic for the check flow (Confirm → Portion → Results, Phase 11 slice 6). Pure: it only
 * reshapes numbers and calls verdict.ts, so every screen shows the same verdict for the same numbers.
 *
 * Where numbers come from decides how they are presented (D-039, D-052):
 * - reference / household table rows are verified;
 * - uncurated table rows (INDB) and the model's reading are estimates (dashed, "≈");
 * - a package label (barcode) is the label's own numbers, never called an AI estimate.
 */
import { NUTRIENT_COLUMNS, NUTRIENT_KEYS, type NutrientKey, type NutrientUnit } from "../services/db/foodSchema";
import type { Food } from "../services/foodTableService";
import type { EstimateBasis, ModelEstimate } from "../types/analysis";
import type { ResultsSource } from "../types/navigation";
import type { NutritionData } from "../types/nutrition";
import type { StoredNutrition } from "../types/searchHistory";
import {
  isUsableAmount,
  pral,
  recommendedPortionGrams,
  servingVerdict,
  scaleNutrients,
  type Amount,
  type Band,
  type DayAmounts,
  type PralResult,
  type ServingAmounts,
  type ServingVerdict,
} from "./verdict";

/** Per-100 g (or per-portion) amounts by food-table key; a missing key is unknown. */
export type NutrientAmounts = Record<NutrientKey, number | null>;
export type PartialAmounts = Partial<Record<NutrientKey, Amount>>;

/** Where the numbers on screen come from. */
export type NumbersSource = "reference" | "household" | "uncurated" | "model" | "label" | "earlier";

/** Every key present, unknown as null (never 0). */
export function fullAmounts(partial: PartialAmounts): NutrientAmounts {
  const out = {} as NutrientAmounts;
  for (const key of NUTRIENT_KEYS) {
    const v = partial[key];
    out[key] = isUsableAmount(v) ? v : null;
  }
  return out;
}

/** Per-100 g numbers of a table food or of a model / label estimate. */
export function perHundredOf(food: Food | null, estimate: ModelEstimate | undefined | null): NutrientAmounts {
  if (food) return fullAmounts(food.per100g);
  return fullAmounts((estimate?.per100g ?? {}) as PartialAmounts);
}

export function numbersSourceOf(input: { food: Food | null; source: ResultsSource; barcode?: string }): NumbersSource {
  if (input.food) return input.food.dataQuality;
  if (input.source === "barcode" || input.barcode) return "label";
  return "model";
}

/**
 * Locale key of the line saying which form a typed "Ask AI" estimate describes (D-061). Dry and cooked
 * differ about threefold per 100 g, so the form is said wherever the numbers show. Null for an
 * estimate without a state (photo, recipe, label, saved before D-061): nothing is claimed.
 */
export function formLineKeyOf(estimate: ModelEstimate | null | undefined): string | null {
  return estimate?.state ? `results.form.${estimate.state}` : null;
}

/**
 * Locale keys of the source line for a typed "Ask AI" estimate (D-061), by where its numbers came
 * from. `text` is null where the plain "AI estimate, not verified" wording stands; null altogether
 * for a model reading without a basis (photo, recipe, saved before D-061).
 */
export function lookupSourceKeysOf(basis: EstimateBasis | undefined): { text: string | null; note: string } | null {
  if (!basis) return null;
  return { text: basis === "web" ? "results.lookup.web" : null, note: `results.lookupNote.${basis}` };
}

/** Estimates get the dashed treatment and "≈"; label numbers do not. */
export function isEstimateSource(source: NumbersSource): boolean {
  return source === "model" || source === "uncurated" || source === "earlier";
}

/** The kit's SourceLine / SourceTag kind for a numbers source. */
export function sourceKindOf(source: NumbersSource): "verified" | "estimate" | "label" {
  if (source === "reference" || source === "household") return "verified";
  if (source === "label") return "label";
  return "estimate";
}

const SOURCE_TAG_KEY: Record<NumbersSource, string> = {
  reference: "confirm.tagTable",
  household: "confirm.tagHouse",
  uncurated: "confirm.tagUncurated",
  label: "kit.source.label",
  model: "confirm.tagAi",
  earlier: "confirm.tagAi",
};

/** The `SourceTag` for a candidate or a dish: its kind and the locale key of its words. */
export function sourceTagOf(source: NumbersSource): { kind: "verified" | "estimate" | "label"; key: string } {
  return { kind: sourceKindOf(source), key: SOURCE_TAG_KEY[source] };
}

/**
 * A dish's name in the app language, and the other language's name to show under it (Gujarati
 * under English when the table has one; English under Gujarati). Missing Gujarati falls back to English.
 */
export function localNames(
  dish: { nameEn: string; nameGu: string | null },
  language: "en" | "gu"
): { name: string; other: string | null } {
  if (language === "gu")
    return dish.nameGu ? { name: dish.nameGu, other: dish.nameEn } : { name: dish.nameEn, other: null };
  return { name: dish.nameEn, other: dish.nameGu };
}

/** A table portion's label ("1 katori") in the app language. */
export function portionLabelOf(portion: { labelEn: string; labelGu: string | null }, language: "en" | "gu"): string {
  return (language === "gu" && portion.labelGu) || portion.labelEn;
}

export function servingAmountsOf(n: PartialAmounts): ServingAmounts {
  return { potassium_mg: n.potassium_mg, phosphorus_mg: n.phosphorus_mg, sodium_mg: n.sodium_mg };
}

export function dayAmountsOf(n: PartialAmounts): DayAmounts {
  return {
    calories: n.kcal,
    potassium_mg: n.potassium_mg,
    phosphorus_mg: n.phosphorus_mg,
    sodium_mg: n.sodium_mg,
    protein_g: n.protein_g,
  };
}

/** A value at the precision the screens show: whole mg / kcal / IU, one decimal for g and mcg. */
export function atDisplayPrecision(value: number | null, unit: "mg" | "kcal" | "iu" | "g" | "mcg"): number | null {
  if (value === null) return null;
  return unit === "g" || unit === "mcg" ? Math.round(value * 10) / 10 : Math.round(value);
}

/** Day amounts at display precision, so the gauges show the same numbers the cards show. */
export function dayAtDisplayPrecision(day: DayAmounts): DayAmounts {
  const r = (v: Amount, unit: "mg" | "kcal" | "g") => atDisplayPrecision(isUsableAmount(v) ? v : null, unit);
  return {
    calories: r(day.calories, "kcal"),
    potassium_mg: r(day.potassium_mg, "mg"),
    phosphorus_mg: r(day.phosphorus_mg, "mg"),
    sodium_mg: r(day.sodium_mg, "mg"),
    protein_g: r(day.protein_g, "g"),
  };
}

export interface PortionAnalysis {
  grams: number;
  /** Amounts in this portion. */
  nutrients: NutrientAmounts;
  verdict: ServingVerdict;
  day: DayAmounts;
  pral: PralResult | null;
}

/** Amounts already for the portion (legacy analyses) → the same verdict outputs. */
export function analysePortionAmounts(nutrients: NutrientAmounts, grams: number): PortionAnalysis {
  return {
    grams,
    nutrients,
    verdict: servingVerdict(servingAmountsOf(nutrients)),
    day: dayAmountsOf(nutrients),
    pral: pral({
      protein_g: nutrients.protein_g,
      phosphorus_mg: nutrients.phosphorus_mg,
      potassium_mg: nutrients.potassium_mg,
      magnesium_mg: nutrients.magnesium_mg,
      calcium_mg: nutrients.calcium_mg,
    }),
  };
}

/** Per-100 g amounts scaled to `grams`, then the verdict outputs. */
export function analysePortion(perHundred: NutrientAmounts, grams: number): PortionAnalysis {
  return analysePortionAmounts(scaleNutrients(perHundred, grams), grams);
}

export type PortionLimit =
  | { kind: "grams"; grams: number }
  | { kind: "any" }
  /** Even the smallest step is over the band. */
  | { kind: "none" }
  /** K, P or Na per 100 g is unknown. */
  | { kind: "unknown" };

/** Largest portion that keeps K, P and Na within `targetBand` (verdict.ts recommendedPortionGrams). */
export function portionLimit(perHundred: NutrientAmounts, targetBand: "low" | "medium"): PortionLimit {
  const serving = servingAmountsOf(perHundred);
  if (![serving.potassium_mg, serving.phosphorus_mg, serving.sodium_mg].every(isUsableAmount)) {
    return { kind: "unknown" };
  }
  const grams = recommendedPortionGrams({ perHundredGrams: serving, targetBand });
  if (grams === null) return { kind: "none" };
  if (grams === Infinity) return { kind: "any" };
  return { kind: "grams", grams };
}

/** Display rows for "Full nutrition": every table column, in table order, with its unit. */
export const FULL_NUTRITION_ROWS: readonly { key: NutrientKey; unit: NutrientUnit }[] = NUTRIENT_COLUMNS.map((c) => ({
  key: c.key,
  unit: c.unit,
}));

// -------------------------------------------------------------------------------------------------
// Legacy analyses (history items and recipes that carry `NutritionData`)

function readPath(data: Partial<NutritionData>, path: string): unknown {
  return path.split(".").reduce<unknown>((node, part) => {
    if (node && typeof node === "object") return (node as Record<string, unknown>)[part];
    return undefined;
  }, data);
}

/** The recommendation older builds wrote on placeholder history items (every mineral 0, levels "low"). */
export const MIGRATED_RECOMMENDATION = /^Migrated from older data format/;

/**
 * Minerals that were never measured. Older builds gave summary-only history items placeholder
 * numbers: 0 for every mineral and vitamin, sometimes with a made-up "caution" flag, "low" levels and
 * the "Migrated from older data format" recommendation; the v0 → v1 backfill wrote the same zeros with
 * no flag. Those zeros are "never measured", not "none". K, P and Na all exactly 0 count as placeholders
 * when the item has a legacy `summary` (whatever its flag), carries the migration recommendation, or
 * has no stored flag. A real analysis with all three at 0 has a flag, no summary and no marker.
 */
export function hasPlaceholderMinerals(
  data: { minerals?: unknown; renalDiet?: unknown } | null | undefined,
  hasSummary: boolean
): boolean {
  const minerals = data?.minerals as Record<string, unknown> | undefined;
  if (!minerals || minerals.potassium !== 0 || minerals.phosphorus !== 0 || minerals.sodium !== 0) return false;
  const renal = data?.renalDiet as { overallSafetyFlag?: unknown; recommendation?: unknown } | undefined;
  const marked = typeof renal?.recommendation === "string" && MIGRATED_RECOMMENDATION.test(renal.recommendation);
  return hasSummary || marked || !renal?.overallSafetyFlag;
}

/**
 * A legacy analysis (numbers for the whole stored weight) as portion amounts; anything missing is
 * unknown. Placeholder zeros (`hasPlaceholderMinerals`; pass `hasSummary` for a history item that
 * carries the legacy `summary`) make every mineral and vitamin unknown.
 */
export function amountsFromLegacy(
  data: Partial<NutritionData> | null | undefined,
  hasSummary = false
): NutrientAmounts {
  const partial: PartialAmounts = {};
  if (data) {
    for (const column of NUTRIENT_COLUMNS) {
      if (column.appField) partial[column.key] = readPath(data, column.appField) as Amount;
    }
    if (hasPlaceholderMinerals(data, hasSummary)) {
      for (const column of NUTRIENT_COLUMNS) {
        if (column.appField?.startsWith("minerals.") || column.appField?.startsWith("vitamins.")) {
          partial[column.key] = null;
        }
      }
    }
  }
  return fullAmounts(partial);
}

/** Band of a stored history item: the saved band for new items, else computed from the legacy numbers. */
export function bandOfStored(item: {
  analysis?: { band: Band };
  nutritionData?: Partial<NutritionData> | null;
  summary?: unknown;
}): Band {
  if (item.analysis) return item.analysis.band;
  return servingVerdict(servingAmountsOf(amountsFromLegacy(item.nutritionData, !!item.summary))).overall;
}

const LEGACY_LEVEL: Record<Band, "low" | "moderate" | "high" | undefined> = {
  low: "low",
  medium: "moderate",
  high: "high",
  unknown: undefined,
};
const LEGACY_FLAG: Record<Band, "safe" | "caution" | "avoid" | undefined> = {
  low: "safe",
  medium: "caution",
  high: "avoid",
  unknown: undefined,
};

/**
 * The legacy `nutritionData` block for a new history item, so older readers keep working. Unknown
 * numbers are stored as null (the legacy type says number; the readers treat null as "Not available"),
 * and the flags are the computed bands, or absent for unknown: never a default.
 */
export function toStoredNutrition(analysis: PortionAnalysis): StoredNutrition {
  const n = analysis.nutrients;
  const num = (v: number | null) => v as number;
  const bands = analysis.verdict.bands;
  return {
    macros: {
      protein: num(n.protein_g),
      carbs: num(n.carbs_g),
      fat: num(n.fat_g),
      fiber: num(n.fibre_g),
      sugar: num(n.sugar_g),
    },
    vitamins: {
      vitaminA: num(n.vitamin_a_iu),
      vitaminC: num(n.vitamin_c_mg),
      vitaminD: num(n.vitamin_d_iu),
      vitaminE: num(n.vitamin_e_mg),
      vitaminK: num(n.vitamin_k_mcg),
      vitaminB1: num(n.thiamin_mg),
      vitaminB2: num(n.riboflavin_mg),
      vitaminB3: num(n.niacin_mg),
      vitaminB6: num(n.vitamin_b6_mg),
      vitaminB12: num(n.vitamin_b12_mcg),
      folate: num(n.folate_mcg),
    },
    minerals: {
      calcium: num(n.calcium_mg),
      iron: num(n.iron_mg),
      magnesium: num(n.magnesium_mg),
      phosphorus: num(n.phosphorus_mg),
      potassium: num(n.potassium_mg),
      sodium: num(n.sodium_mg),
      zinc: num(n.zinc_mg),
      selenium: num(n.selenium_mcg),
    },
    renalDiet: {
      suitableForKidneyDisease: false,
      overallSafetyFlag: LEGACY_FLAG[analysis.verdict.overall] as StoredNutrition["renalDiet"]["overallSafetyFlag"],
      primaryConcerns: [],
      potassiumLevel: LEGACY_LEVEL[bands.potassium] as StoredNutrition["renalDiet"]["potassiumLevel"],
      phosphorusLevel: LEGACY_LEVEL[bands.phosphorus] as StoredNutrition["renalDiet"]["phosphorusLevel"],
      sodiumLevel: LEGACY_LEVEL[bands.sodium] as StoredNutrition["renalDiet"]["sodiumLevel"],
      proteinLevel: undefined as unknown as StoredNutrition["renalDiet"]["proteinLevel"],
      recommendation: "",
      warnings: [],
      modifications: "",
    },
  };
}

/** Grams parsed from what the user typed ("80", "80.5", "80,5"); null unless a finite number > 0 and ≤ max. */
export function parseGrams(text: string, max: number): number | null {
  const cleaned = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 && value <= max ? value : null;
}
