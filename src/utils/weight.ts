/**
 * Weight input helpers shared by WeightInput, TextSearch and AddFoodModal.
 * Replaces the VolumeEstimationService pass-through (removed in Phase 5).
 */
import { config } from "../config";

export const MIN_WEIGHT_G = 1;
export const MAX_WEIGHT_G = config.app.maxWeight;

/** Quick-pick portions in grams; labels are i18n keys under `weight.quick.*`. */
export const QUICK_WEIGHTS: { grams: number; labelKey: string }[] = [
  { grams: 50, labelKey: "weight.quick.small" },
  { grams: 100, labelKey: "weight.quick.medium" },
  { grams: 150, labelKey: "weight.quick.large" },
  { grams: 200, labelKey: "weight.quick.extraLarge" },
  { grams: 250, labelKey: "weight.quick.meal" },
  { grams: 300, labelKey: "weight.quick.largeMeal" },
];

export type WeightValidation = { ok: true; grams: number } | { ok: false; errorKey: string };

/** Validate free-text weight input. Error keys live under `weight.errors.*`. */
export function validateWeightInput(text: string | number): WeightValidation {
  const value = typeof text === "number" ? text : parseFloat(String(text).replace(",", "."));
  if (!Number.isFinite(value)) return { ok: false, errorKey: "weight.errors.notANumber" };
  if (value < MIN_WEIGHT_G) return { ok: false, errorKey: "weight.errors.tooLow" };
  if (value > MAX_WEIGHT_G) return { ok: false, errorKey: "weight.errors.tooHigh" };
  return { ok: true, grams: Math.round(value * 10) / 10 };
}

/** Keep only digits and a single decimal point while the user types. */
export function sanitizeNumericInput(text: string): string {
  const cleaned = text.replace(/[^0-9.]/g, "");
  const [whole, ...rest] = cleaned.split(".");
  return rest.length ? `${whole}.${rest.join("")}` : whole;
}
