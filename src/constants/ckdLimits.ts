/**
 * Daily intake limits and per-serving bands. Single source of truth for every "remaining
 * allowance", "% of daily limit", per-serving verdict and portion calculation (plan.md Phase 3,
 * decisions D-020, D-041). No screen or prompt hardcodes any of these numbers.
 *
 * Daily limits: confirmed by the family's nephrologist for the household (CKD stage 4–5):
 * 2000 kcal, potassium 2000 mg, phosphorus 800 mg, sodium 2000 mg, protein 40 g. They become a
 * per-person setting later (Phase 11 data layer); a nephrologist or renal dietitian sets them.
 */
export interface DailyLimits {
  calories: number; // kcal
  potassium: number; // mg
  phosphorus: number; // mg
  sodium: number; // mg
  protein: number; // g
}

export type DailyLimitKey = keyof DailyLimits;

/** The unit of each daily limit; the names match `common.units.*` and the kit's `Unit`. */
export type DailyLimitUnit = "kcal" | "mg" | "g";

export const CKD_DAILY_LIMITS: Readonly<DailyLimits> = Object.freeze({
  calories: 2000,
  potassium: 2000,
  phosphorus: 800,
  sodium: 2000,
  protein: 40,
});

export const DAILY_LIMIT_UNITS: Readonly<Record<DailyLimitKey, DailyLimitUnit>> = Object.freeze({
  calories: "kcal",
  potassium: "mg",
  phosphorus: "mg",
  sodium: "mg",
  protein: "g",
});

/** The three headline nutrients that get a per-serving band. */
export type HeadlineNutrient = "potassium" | "phosphorus" | "sodium";

export interface ServingBand {
  /** Largest amount (mg per serving) that is still "low": low is `mg <= lowMax`. */
  lowMax: number;
  /** Smallest amount (mg per serving) that is "high": high is `mg >= highMin`. Between is "medium". */
  highMin: number;
}

/**
 * Per-serving bands in mg (D-041; docs/research/ai-model.md §5.3). Non-integer amounts fall in
 * the band whose bounds they sit between, so 150.5 mg potassium is medium and 250.5 mg is medium.
 *
 * - Potassium, American Kidney Fund: low ≤ 150, medium 151–250, high ≥ 251 (DaVita quotes the same).
 * - Phosphorus, American Kidney Fund: low ≤ 100, medium 101–199, high ≥ 200. AKF writes the medium
 *   band as "100–199"; we read 100 as low, matching its low line (≤ 100) and eval/bands.ts.
 * - Sodium, FDA: low ≤ 140 ("low sodium" claim), high ≥ 460 (20% of the 2300 mg Daily Value),
 *   medium in between.
 */
export const SERVING_BANDS: Readonly<Record<HeadlineNutrient, Readonly<ServingBand>>> = Object.freeze({
  potassium: Object.freeze({ lowMax: 150, highMin: 251 }),
  phosphorus: Object.freeze({ lowMax: 100, highMin: 200 }),
  sodium: Object.freeze({ lowMax: 140, highMin: 460 }),
});

/** Share of a daily limit, clamped to 0–100. Returns null when the value is not a usable number. */
export function percentOfLimit(value: number | null | undefined, limit: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || limit <= 0) return null;
  return Math.min((value / limit) * 100, 100);
}
