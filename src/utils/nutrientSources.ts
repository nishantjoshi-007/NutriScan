/**
 * Per-value sources for the barcode flow (D-060). A packaged food's per-100 g values are exact where
 * the label has them and estimated where it does not, in this order: label → Open Food Facts'
 * ingredient-based estimate → AI estimate (from the ingredient list and web pages about the product,
 * or a rough guess from the name and category alone) → unknown. Pure helpers shared by
 * barcodeService, labelEstimateService and the Barcode / Portion / Results screens.
 */
import type { ModelEstimatePer100g, NutrientSource, SourcedAmount } from "../types/analysis";
import { isUsableAmount, type Amount } from "./verdict";

export type Per100gKey = keyof ModelEstimatePer100g;

/** Every per-100 g key, in food-table order. */
export const PER100G_KEYS: readonly Per100gKey[] = [
  "kcal",
  "protein_g",
  "carbs_g",
  "fat_g",
  "potassium_mg",
  "phosphorus_mg",
  "sodium_mg",
  "calcium_mg",
  "magnesium_mg",
];

/**
 * The values whose absence is worth an AI call: the three headline minerals, protein and energy.
 * Calcium, magnesium, carbs and fat are filled when a call happens, but never trigger one alone.
 */
export const ESTIMATE_TRIGGER_KEYS: readonly Per100gKey[] = [
  "potassium_mg",
  "phosphorus_mg",
  "sodium_mg",
  "protein_g",
  "kcal",
];

export type SourcedPer100g = Record<Per100gKey, SourcedAmount>;
/** Plain per-100 g numbers, null where unknown. */
export type Per100gAmounts = { [K in Per100gKey]: number | null };
export type Per100gSources = Partial<Record<Per100gKey, NutrientSource>>;

/**
 * Physical limits per 100 g, for every layer (label, OFF's estimate, the AI estimate): a value above
 * its cap is a data error (a contributor typing mg into a g field, a model slip) and becomes unknown,
 * never shown. Sodium: pure salt is 39.3 g sodium per 100 g. Potassium, phosphorus, calcium and
 * magnesium: well above ordinary foods (dried fruit and spices stay under 5 g K, milk powders under
 * 1.5 g P), so a contributor's unit slip (mg typed as g) is caught. A potassium-chloride salt
 * substitute (about 52 g K per 100 g) is over the cap too and reads "Not available": a missing value
 * is the safe error, a wrong one is not. Energy: pure fat. Macros: 100 g of anything.
 */
export const PER_100G_MAX: Readonly<Record<Per100gKey, number>> = Object.freeze({
  kcal: 900,
  protein_g: 100,
  carbs_g: 100,
  fat_g: 100,
  potassium_mg: 20_000,
  phosphorus_mg: 5_000,
  sodium_mg: 39_500,
  calcium_mg: 10_000,
  magnesium_mg: 5_000,
});

/** Protein + carbohydrate + fat can exceed 100 g per 100 g only by rounding on the label. */
export const MACRO_SUM_MAX_G = 105;
export const MACRO_KEYS: readonly Per100gKey[] = ["protein_g", "carbs_g", "fat_g"];

/**
 * One layer's values with the physical limits applied: a value over its cap becomes null, and when
 * protein + carbs + fat (the known ones) add up to more than `MACRO_SUM_MAX_G`, all three are null:
 * at least one is wrong and there is no telling which.
 */
export function capPer100g<T extends Partial<Record<Per100gKey, Amount>>>(values: T): T {
  const out = { ...values };
  for (const key of PER100G_KEYS) {
    const v = out[key];
    if (typeof v === "number" && v > PER_100G_MAX[key]) (out as Record<Per100gKey, Amount>)[key] = null;
  }
  const sum = MACRO_KEYS.reduce((total, key) => {
    const v = out[key];
    return total + (isUsableAmount(v) ? v : 0);
  }, 0);
  if (sum > MACRO_SUM_MAX_G) {
    for (const key of MACRO_KEYS) if (key in out) (out as Record<Per100gKey, Amount>)[key] = null;
  }
  return out;
}

/**
 * After layers are merged: when the macros together exceed `MACRO_SUM_MAX_G`, the estimated ones are
 * dropped back to unknown (each layer passed `capPer100g` alone, so the label's own values are
 * consistent; an estimate that breaks the sum is the one that goes).
 */
export function dropInconsistentEstimates(values: SourcedPer100g): SourcedPer100g {
  const sum = MACRO_KEYS.reduce((total, key) => {
    const v = values[key].amount;
    return total + (isUsableAmount(v) ? v : 0);
  }, 0);
  if (sum <= MACRO_SUM_MAX_G) return values;
  const out = { ...values };
  for (const key of MACRO_KEYS) {
    if (isEstimatedSource(out[key].source)) out[key] = { amount: null, source: "unknown" };
  }
  return out;
}

export type EstimatedSource = "label_dv" | "off_estimate" | "ai_estimate" | "ai_guess";

/** OFF's or the model's estimate (or its rough guess): shown with "≈" and a source tag. */
export function isEstimatedSource(source: NutrientSource | undefined): source is EstimatedSource {
  return source === "label_dv" || source === "off_estimate" || source === "ai_estimate" || source === "ai_guess";
}

/** One value: a usable amount keeps its source; anything else is unknown with a null amount. */
export function sourced(amount: Amount, source: Exclude<NutrientSource, "unknown">): SourcedAmount {
  return isUsableAmount(amount) ? { amount, source } : { amount: null, source: "unknown" };
}

/** Plain numbers (null where unknown), the shape every number-only caller uses. */
export function amountsOf(values: SourcedPer100g): Per100gAmounts {
  const out = {} as Per100gAmounts;
  for (const key of PER100G_KEYS) {
    const amount = values[key].amount;
    out[key] = isUsableAmount(amount) ? amount : null;
  }
  return out;
}

export function sourcesOf(values: SourcedPer100g): Per100gSources {
  const out: Per100gSources = {};
  for (const key of PER100G_KEYS) out[key] = values[key].source;
  return out;
}

/** Keys no layer has filled yet. */
export function unknownKeys(values: SourcedPer100g): Per100gKey[] {
  return PER100G_KEYS.filter((key) => values[key].source === "unknown");
}

/**
 * Fill the unknown slots from `estimates` (per 100 g, app units) with `source`. A slot that already
 * has a value is never touched, so an estimate can never override a label value or an earlier layer.
 */
export function fillUnknown(
  values: SourcedPer100g,
  estimates: Partial<Record<Per100gKey, Amount>>,
  source: EstimatedSource
): SourcedPer100g {
  const out = { ...values };
  for (const key of PER100G_KEYS) {
    if (out[key].source !== "unknown") continue;
    const value = estimates[key];
    if (isUsableAmount(value)) out[key] = { amount: value, source };
  }
  return out;
}

/** Estimated keys from a sources map, in table order (empty when there is none). */
export function estimatedKeys(sources: Per100gSources | undefined | null): Per100gKey[] {
  if (!sources) return [];
  return PER100G_KEYS.filter((key) => isEstimatedSource(sources[key]));
}

/** Locale key of the per-card source tag ("Estimated from ingredients" / "AI estimate" / "Rough AI guess"); null for exact or unknown. */
export function sourceTagKeyOf(source: NutrientSource | undefined): string | null {
  if (source === "label_dv") return "kit.source.labelDv";
  if (source === "off_estimate") return "kit.source.offEstimate";
  if (source === "ai_estimate") return "kit.source.aiEstimate";
  if (source === "ai_guess") return "kit.source.aiGuess";
  return null;
}
