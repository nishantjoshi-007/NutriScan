/**
 * Per-serving verdict bands used as eval ground truth (docs/research/ai-model.md §7, D-041).
 *
 *   Potassium  (AKF):  low ≤ 150 mg · medium 151–250 · high ≥ 251
 *   Phosphorus (AKF):  low ≤ 100 mg · medium 101–199 · high ≥ 200   (AKF writes "100–199"; 100 is low)
 *   Sodium     (FDA):  low ≤ 140 mg · medium 141–459 · high ≥ 460   (≥ 20% DV)
 *
 * Non-integer values fall in the band whose bounds they sit between (250.5 mg K is medium).
 * The overall band is the worst of the three. The thresholds are the app's own SERVING_BANDS
 * (src/constants/ckdLimits.ts), so the eval ground truth and src/utils/verdict.ts cannot drift.
 * Ground truth is always a known number, so these helpers have no "unknown" band.
 */
import { type HeadlineNutrient, SERVING_BANDS } from "../src/constants/ckdLimits";

export type { HeadlineNutrient };
export type Band = "low" | "medium" | "high";

export const HEADLINE_NUTRIENTS: readonly HeadlineNutrient[] = ["potassium", "phosphorus", "sodium"];

export const BAND_THRESHOLDS: Readonly<Record<HeadlineNutrient, { lowMax: number; highMin: number }>> = SERVING_BANDS;

export const BAND_RANK: Record<Band, number> = { low: 0, medium: 1, high: 2 };

export function bandFor(nutrient: HeadlineNutrient, mg: number): Band {
  const t = BAND_THRESHOLDS[nutrient];
  if (mg <= t.lowMax) return "low";
  if (mg >= t.highMin) return "high";
  return "medium";
}

export function worstBand(bands: Band[]): Band {
  return bands.reduce<Band>((worst, b) => (BAND_RANK[b] > BAND_RANK[worst] ? b : worst), "low");
}

export interface Bands {
  potassium: Band;
  phosphorus: Band;
  sodium: Band;
  overall: Band;
}

export function bandsFor(mg: { potassiumMg: number; phosphorusMg: number; sodiumMg: number }): Bands {
  const potassium = bandFor("potassium", mg.potassiumMg);
  const phosphorus = bandFor("phosphorus", mg.phosphorusMg);
  const sodium = bandFor("sodium", mg.sodiumMg);
  return { potassium, phosphorus, sodium, overall: worstBand([potassium, phosphorus, sodium]) };
}

/** The model's overallSafetyFlag on the same three-step scale. */
export function bandFromSafetyFlag(flag: "safe" | "caution" | "avoid"): Band {
  return flag === "safe" ? "low" : flag === "caution" ? "medium" : "high";
}

/** The model's per-nutrient level enum on the same three-step scale. */
export function bandFromLevel(level: "low" | "moderate" | "high"): Band {
  return level === "moderate" ? "medium" : level;
}
