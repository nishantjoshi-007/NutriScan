/**
 * Per-serving verdict bands used as eval ground truth (docs/research/ai-model.md §7, D-041).
 *
 *   Potassium  (AKF):  low ≤ 150 mg · medium 151–250 · high ≥ 251
 *   Phosphorus (AKF):  low ≤ 100 mg · medium 101–199 · high ≥ 200   (AKF writes "100–199"; 100 is low)
 *   Sodium     (FDA):  low ≤ 140 mg · medium 141–459 · high ≥ 460   (≥ 20% DV)
 *
 * Non-integer values fall in the band whose bounds they sit between (250.5 mg K is medium).
 * The overall band is the worst of the three. These are eval rules only; the app's own verdict
 * moves to src/utils/safety in Phase 11 slice 1, and this file should then import from there.
 */
export type Band = "low" | "medium" | "high";
export type HeadlineNutrient = "potassium" | "phosphorus" | "sodium";

export const HEADLINE_NUTRIENTS: readonly HeadlineNutrient[] = ["potassium", "phosphorus", "sodium"];

export const BAND_THRESHOLDS: Readonly<Record<HeadlineNutrient, { lowMax: number; highMin: number }>> = {
  potassium: { lowMax: 150, highMin: 251 },
  phosphorus: { lowMax: 100, highMin: 200 },
  sodium: { lowMax: 140, highMin: 460 },
};

const RANK: Record<Band, number> = { low: 0, medium: 1, high: 2 };

export function bandFor(nutrient: HeadlineNutrient, mg: number): Band {
  const t = BAND_THRESHOLDS[nutrient];
  if (mg <= t.lowMax) return "low";
  if (mg >= t.highMin) return "high";
  return "medium";
}

export function worstBand(bands: Band[]): Band {
  return bands.reduce<Band>((worst, b) => (RANK[b] > RANK[worst] ? b : worst), "low");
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
