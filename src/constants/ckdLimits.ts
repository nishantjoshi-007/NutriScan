/**
 * Daily intake limits used everywhere a "remaining allowance" or "% of daily limit" is shown
 * or sent to the model. Single source of truth (plan.md Phase 3, decisions D-020).
 *
 * Defaults follow common CKD stage 3–4 guidance: sodium under 2 g, potassium 2–3 g,
 * phosphorus 800–1000 mg. They are placeholders for a per-user setting; a nephrologist or
 * renal dietitian sets the real numbers for each patient.
 */
export interface DailyLimits {
  calories: number; // kcal
  potassium: number; // mg
  phosphorus: number; // mg
  sodium: number; // mg
}

export const CKD_DAILY_LIMITS: Readonly<DailyLimits> = Object.freeze({
  calories: 2000,
  potassium: 2000,
  phosphorus: 800,
  sodium: 2000,
});

/** Share of a daily limit, clamped to 0–100. Returns null when the value is not a usable number. */
export function percentOfLimit(value: number | null | undefined, limit: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || limit <= 0) return null;
  return Math.min((value / limit) * 100, 100);
}
