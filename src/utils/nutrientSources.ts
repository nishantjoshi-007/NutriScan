/**
 * Per-value sources for the barcode flow (D-060). A packaged food's per-100 g values are exact where
 * the label has them and estimated where it does not, in this order: label → Open Food Facts'
 * ingredient-based estimate → AI estimate from the ingredient list → unknown. Pure helpers shared by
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

/** OFF's or the model's estimate: shown with "≈" and a source tag. */
export function isEstimatedSource(source: NutrientSource | undefined): source is "off_estimate" | "ai_estimate" {
  return source === "off_estimate" || source === "ai_estimate";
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
  source: "off_estimate" | "ai_estimate"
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

/** Locale key of the per-card source tag ("Estimated from ingredients" / "AI estimate"); null for exact or unknown. */
export function sourceTagKeyOf(source: NutrientSource | undefined): string | null {
  if (source === "off_estimate") return "kit.source.offEstimate";
  if (source === "ai_estimate") return "kit.source.aiEstimate";
  return null;
}
