/**
 * Renal verdict arithmetic (D-041). Every verdict the app shows is computed here from numbers and
 * the thresholds in `src/constants/ckdLimits.ts`; it is never taken from the model. Pure functions,
 * no I/O, no React.
 *
 * The rule that matters (CLAUDE.md "Medical safety rules"): an input that is null, undefined, NaN,
 * infinite or negative is *unknown*, and unknown propagates. A missing potassium value must never
 * make a food look low, and nothing here falls back to "low", "within" or "absent".
 *
 * Deliberately absent: oxalate, purine and "dialysis-friendly". The app has no sourced data for
 * them, so screens render `NOT_AVAILABLE_LABEL_KEY` and nothing in this module reads those fields.
 *
 * Units: potassium, phosphorus, sodium, magnesium and calcium in mg; protein in g; energy in kcal.
 */
import {
  CKD_DAILY_LIMITS,
  type DailyLimitKey,
  type DailyLimits,
  type HeadlineNutrient,
  SERVING_BANDS,
} from "../constants/ckdLimits";
import type { IconName } from "../components/ui/icons/paths";
import type { Tone } from "../theme/tones";

export type { HeadlineNutrient };

/**
 * Presentation of a status: a semantic tone (resolved to theme colours by components) plus a kit icon
 * and a label, so no status is ever shown by colour alone.
 */
export interface StatusPresentation {
  tone: Tone;
  /** Kit icon name (src/components/ui/icons/paths.ts). */
  icon: IconName;
  /** i18n key for the human label. */
  labelKey: string;
}

/** An amount as it arrives from a table, a label or the model: anything but a finite number ≥ 0 is unknown. */
export type Amount = number | null | undefined;

export type KnownBand = "low" | "medium" | "high";
export type Band = KnownBand | "unknown";

/** Order used for `drivers` and anywhere the three headline nutrients are listed. */
export const HEADLINE_NUTRIENTS: readonly HeadlineNutrient[] = Object.freeze(["potassium", "phosphorus", "sodium"]);

/** Label for fields the app has no sourced data for (oxalate, purine, dialysis-friendly). */
export const NOT_AVAILABLE_LABEL_KEY = "verdict.notAvailable";

const BAND_RANK: Record<KnownBand, number> = { low: 0, medium: 1, high: 2 };

/** True for a finite number ≥ 0; everything else is unknown. */
export function isUsableAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function usable(value: unknown): number | null {
  return isUsableAmount(value) ? value : null;
}

// -------------------------------------------------------------------------------------------------
// Presentation: a band maps to an existing `Tone` plus icon and label, so no screen switches on it.

export const BAND_PRESENTATION: Readonly<Record<Band, StatusPresentation>> = Object.freeze({
  low: { tone: "success", icon: "safe", labelKey: "verdict.band.low" },
  medium: { tone: "warning", icon: "caution", labelKey: "verdict.band.medium" },
  high: { tone: "danger", icon: "avoid", labelKey: "verdict.band.high" },
  unknown: { tone: "neutral", icon: "unknown", labelKey: "verdict.band.unknown" },
});

/** low → success, medium → warning, high → danger, unknown → neutral. */
export function toTone(band: Band): Tone {
  return BAND_PRESENTATION[band].tone;
}

// -------------------------------------------------------------------------------------------------
// Per-serving bands

/**
 * AKF / FDA per-serving band for one headline nutrient (SERVING_BANDS); unknown for an unusable amount.
 * Banded at display precision: the amount is rounded to the nearest whole mg first, because the UI
 * shows whole mg and "251 mg" must never carry the band of 250.4.
 */
export function nutrientBand(nutrient: HeadlineNutrient, mg: Amount): Band {
  if (!isUsableAmount(mg)) return "unknown";
  const shown = Math.round(mg);
  const { lowMax, highMin } = SERVING_BANDS[nutrient];
  if (shown <= lowMax) return "low";
  if (shown >= highMin) return "high";
  return "medium";
}

export interface ServingAmounts {
  potassium_mg: Amount;
  phosphorus_mg: Amount;
  sodium_mg: Amount;
}

export interface ServingVerdict {
  /** High if any nutrient is high; otherwise unknown if any is unknown; otherwise the worst known band. */
  overall: Band;
  /** Nutrients at the overall band (for unknown: the nutrients that are unknown), in K, P, Na order. */
  drivers: HeadlineNutrient[];
  /** Each nutrient's own band, so a screen can still show a known "high" next to an unknown. */
  bands: Record<HeadlineNutrient, Band>;
}

const SERVING_FIELD: Record<HeadlineNutrient, keyof ServingAmounts> = {
  potassium: "potassium_mg",
  phosphorus: "phosphorus_mg",
  sodium: "sodium_mg",
};

/** Overall per-serving verdict: the worst band among K, P and Na; any unknown makes the whole verdict unknown. */
export function servingVerdict(amounts: ServingAmounts): ServingVerdict {
  const bands = {} as Record<HeadlineNutrient, Band>;
  for (const n of HEADLINE_NUTRIENTS) bands[n] = nutrientBand(n, amounts[SERVING_FIELD[n]]);

  // A known "high" can never be lowered by a missing value, so high wins over unknown. Below that,
  // any unknown makes the whole verdict unknown: a missing potassium must never read as low.
  const high = HEADLINE_NUTRIENTS.filter((n) => bands[n] === "high");
  if (high.length > 0) return { overall: "high", drivers: high, bands };
  const unknown = HEADLINE_NUTRIENTS.filter((n) => bands[n] === "unknown");
  if (unknown.length > 0) return { overall: "unknown", drivers: unknown, bands };

  const overall: KnownBand = HEADLINE_NUTRIENTS.some((n) => bands[n] === "medium") ? "medium" : "low";
  return { overall, drivers: HEADLINE_NUTRIENTS.filter((n) => bands[n] === overall), bands };
}

// -------------------------------------------------------------------------------------------------
// Daily limits

/**
 * Amount as a fraction of the daily limit (0.5 = half, 1.2 = 20% over; not clamped).
 * Null for an unusable amount or limit.
 */
export function shareOfDailyLimit(
  nutrient: DailyLimitKey,
  amount: Amount,
  limits: Readonly<DailyLimits> = CKD_DAILY_LIMITS
): number | null {
  const limit = limits[nutrient];
  if (!isUsableAmount(amount) || !isUsableAmount(limit) || limit === 0) return null;
  return amount / limit;
}

/** Usual-day or portion amounts against the daily limits. */
export interface DayAmounts {
  calories: Amount;
  potassium_mg: Amount;
  phosphorus_mg: Amount;
  sodium_mg: Amount;
  protein_g: Amount;
}

export type DayFitStatus = "within" | "over" | "unknown";

export interface DayFit {
  usual: number | null;
  portion: number | null;
  limit: number;
  /** usual + portion, or null when either is unknown. */
  total: number | null;
  /** total − limit when over, else null. */
  overBy: number | null;
  /** limit − total when within (0 at exactly the limit), else null. */
  left: number | null;
  /** Exactly at the limit is within; above it is over. */
  status: DayFitStatus;
}

const DAY_FIELD: Record<DailyLimitKey, keyof DayAmounts> = {
  calories: "calories",
  potassium: "potassium_mg",
  phosphorus: "phosphorus_mg",
  sodium: "sodium_mg",
  protein: "protein_g",
};

/** Display precision of a day total: whole mg / kcal, one decimal for protein in g (as the UI shows them). */
function atDisplayPrecision(key: DailyLimitKey, value: number): number {
  return key === "protein" ? Math.round(value * 10) / 10 : Math.round(value);
}

const DAY_KEYS: readonly DailyLimitKey[] = ["calories", "potassium", "phosphorus", "sodium", "protein"];

/** Does this portion fit on top of the usual day? Per nutrient, unknown propagates independently. */
export function fitsUsualDay(
  input: { usual: DayAmounts; portion: DayAmounts },
  limits: Readonly<DailyLimits> = CKD_DAILY_LIMITS
): Record<DailyLimitKey, DayFit> {
  const out = {} as Record<DailyLimitKey, DayFit>;
  for (const key of DAY_KEYS) {
    const field = DAY_FIELD[key];
    const usual = usable(input.usual[field]);
    const portion = usable(input.portion[field]);
    const limit = limits[key];
    const total = usual !== null && portion !== null ? usual + portion : null;
    if (!isUsableAmount(limit) || limit === 0) {
      out[key] = { usual, portion, limit, total, overBy: null, left: null, status: "unknown" };
    } else if (total === null && portion !== null && atDisplayPrecision(key, portion) > limit) {
      // The portion alone is over the limit; a missing usual-day value cannot bring it back within.
      out[key] = {
        usual,
        portion,
        limit,
        total,
        overBy: atDisplayPrecision(key, portion - limit),
        left: null,
        status: "over",
      };
    } else if (total === null && usual !== null && atDisplayPrecision(key, usual) > limit) {
      // The usual day alone is over the limit; a missing portion value cannot bring it back within.
      out[key] = {
        usual,
        portion,
        limit,
        total,
        overBy: atDisplayPrecision(key, usual - limit),
        left: null,
        status: "over",
      };
    } else if (total === null) {
      out[key] = { usual, portion, limit, total, overBy: null, left: null, status: "unknown" };
    } else if (atDisplayPrecision(key, total) > limit) {
      // Compared at display precision: 2000.04 shows as 2000 and is within; an overage is >= 1 (>= 0.1 for protein) and has no hidden decimals.
      out[key] = {
        usual,
        portion,
        limit,
        total,
        overBy: atDisplayPrecision(key, total - limit),
        left: null,
        status: "over",
      };
    } else {
      out[key] = { usual, portion, limit, total, overBy: null, left: Math.max(0, limit - total), status: "within" };
    }
  }
  return out;
}

export const DAY_FIT_PRESENTATION: Readonly<Record<DayFitStatus, StatusPresentation>> = Object.freeze({
  within: { tone: "success", icon: "safe", labelKey: "verdict.day.within" },
  over: { tone: "danger", icon: "up", labelKey: "verdict.day.over" },
  unknown: { tone: "neutral", icon: "unknown", labelKey: "verdict.day.unknown" },
});

// -------------------------------------------------------------------------------------------------
// Scaling and portions

/** Per-100 g values scaled linearly to `grams`. Unusable values stay null; unusable grams make every value null. */
export function scaleNutrients<K extends string>(
  perHundred: Readonly<Record<K, Amount>>,
  grams: Amount
): Record<K, number | null> {
  const out = {} as Record<K, number | null>;
  const g = usable(grams);
  for (const key of Object.keys(perHundred) as K[]) {
    const v = usable(perHundred[key]);
    out[key] = v === null || g === null ? null : (v * g) / 100;
  }
  return out;
}

/** Portions are offered in whole steps of this many grams. */
export const PORTION_STEP_GRAMS = 5;

/**
 * Largest portion, rounded down to PORTION_STEP_GRAMS, at which K, P and Na all stay within
 * `targetBand` ("medium" means low or medium). Null when any per-100 g value is unknown or even
 * one step is over the band. `Infinity` when none of the three bounds it (all are 0 mg per 100 g).
 */
export function recommendedPortionGrams(input: {
  perHundredGrams: ServingAmounts;
  targetBand: "low" | "medium";
}): number | null {
  const { perHundredGrams, targetBand } = input;
  const target = BAND_RANK[targetBand];
  const per100: number[] = [];
  for (const n of HEADLINE_NUTRIENTS) {
    const v = usable(perHundredGrams[SERVING_FIELD[n]]);
    if (v === null) return null;
    per100.push(v);
  }

  // Upper bound per nutrient from the band edge, then check candidates on the step grid.
  let bound = Infinity;
  HEADLINE_NUTRIENTS.forEach((n, i) => {
    if (per100[i] === 0) return;
    const { lowMax, highMin } = SERVING_BANDS[n];
    const edgeMg = targetBand === "low" ? lowMax : highMin;
    bound = Math.min(bound, (edgeMg * 100) / per100[i]);
  });
  if (bound === Infinity) return Infinity;

  const fits = (grams: number) =>
    HEADLINE_NUTRIENTS.every((n, i) => {
      const band = nutrientBand(n, (per100[i] * grams) / 100);
      return band !== "unknown" && BAND_RANK[band] <= target;
    });

  let grams = Math.floor(bound / PORTION_STEP_GRAMS) * PORTION_STEP_GRAMS;
  while (grams >= PORTION_STEP_GRAMS && !fits(grams)) grams -= PORTION_STEP_GRAMS;
  return grams >= PORTION_STEP_GRAMS ? grams : null;
}

// -------------------------------------------------------------------------------------------------
// PRAL (potential renal acid load), Remer & Manz 1995

export type PralSign = "acid" | "alkaline" | "neutral";

export interface PralInput {
  protein_g: Amount;
  phosphorus_mg: Amount;
  potassium_mg: Amount;
  magnesium_mg?: Amount;
  calcium_mg?: Amount;
}

export interface PralResult {
  /** mEq for the amounts given; positive = acid-forming, negative = alkaline-forming. Unrounded. */
  value: number;
  sign: PralSign;
  /**
   * True when magnesium or calcium was unknown and counted as 0. Both only lower PRAL, so a partial
   * value overstates acidity: "alkaline" stays right, "acid" may not be.
   */
  partial: boolean;
}

export const PRAL_COEFFICIENTS = Object.freeze({
  protein_g: 0.4888,
  phosphorus_mg: 0.0366,
  potassium_mg: -0.0205,
  magnesium_mg: -0.0263,
  calcium_mg: -0.0125,
});

/** |PRAL| below this is "neutral": it rounds to 0.0 at one decimal, so the word never contradicts the number. */
export const PRAL_NEUTRAL_EPSILON = 0.05;

/**
 * Signed PRAL in mEq. Null when protein, phosphorus or potassium is unknown. There are no sourced
 * per-food PRAL bands, so the sign is information, not a verdict: it has label keys but no tone.
 */
export function pral(input: PralInput): PralResult | null {
  const protein = usable(input.protein_g);
  const phosphorus = usable(input.phosphorus_mg);
  const potassium = usable(input.potassium_mg);
  if (protein === null || phosphorus === null || potassium === null) return null;
  const magnesium = usable(input.magnesium_mg);
  const calcium = usable(input.calcium_mg);
  const c = PRAL_COEFFICIENTS;
  const value =
    c.protein_g * protein +
    c.phosphorus_mg * phosphorus +
    c.potassium_mg * potassium +
    c.magnesium_mg * (magnesium ?? 0) +
    c.calcium_mg * (calcium ?? 0);
  const sign: PralSign = Math.abs(value) < PRAL_NEUTRAL_EPSILON ? "neutral" : value > 0 ? "acid" : "alkaline";
  return { value, sign, partial: magnesium === null || calcium === null };
}

export const PRAL_LABEL_KEYS: Readonly<Record<PralSign | "unknown", string>> = Object.freeze({
  acid: "verdict.pral.acid",
  alkaline: "verdict.pral.alkaline",
  neutral: "verdict.pral.neutral",
  unknown: "verdict.pral.unknown",
});

// -------------------------------------------------------------------------------------------------
// Phosphate additives

export type AdditiveFlag = "present" | "absent" | "unknown";

/**
 * Any "phos" in an ingredient list (phosphoric acid, sodium / calcium / potassium phosphate, pyro-,
 * tri-, hexametaphosphate). It also matches "phosphorus" and "phosphatidylcholine": the word
 * phosphorus does not normally appear in an ingredient list, and a false "present" is the safe error.
 */
export const PHOSPHATE_NAME_PATTERN = /phos/i;

/**
 * Phosphate additive numbers: 338 phosphoric acid, 339 sodium phosphates, 340 potassium phosphates,
 * 341 calcium phosphates, 342 ammonium phosphates, 343 magnesium phosphates, 450 diphosphates,
 * 451 triphosphates, 452 polyphosphates, 541 sodium aluminium phosphate, and the phosphated starches
 * 1410 monostarch phosphate, 1412 distarch phosphate, 1413 phosphated distarch phosphate,
 * 1414 acetylated distarch phosphate, 1442 hydroxypropyl distarch phosphate (NKF; Barreto 2019).
 */
const PHOSPHATE_CODES = "33[89]|34[0-3]|45[0-2]|541|1410|1412|1413|1414|1442";

/**
 * "E450", "INS 451", "INS No. 450", "INS:451", and bare numbers that sit in a bracket or list
 * ("(500(ii), 450(i))", "(452(i))"). Anything longer ("E3390") or a non-phosphate number
 * ("E330", "500(ii)") does not match. A false "present" is the safe error.
 */
export const PHOSPHATE_CODE_PATTERN = new RegExp(
  `(?:\\b(?:E|INS)[\\s.:-]*(?:No\\.?[\\s.:-]*)?|(?<=[(,;]\\s*))(?<![\\d.])(?:${PHOSPHATE_CODES})(?![\\d\\w])`,
  "i"
);

/**
 * Phosphate-additive flag for an ingredient list (additive phosphorus is absorbed ~90% vs ~40–60%
 * for natural phosphorus). Unknown when there is no list or it is empty; "absent" only means none is listed.
 */
export function phosphateAdditiveFlag(ingredients: readonly string[] | string | null | undefined): AdditiveFlag {
  if (ingredients == null) return "unknown";
  const parts = typeof ingredients === "string" ? [ingredients] : ingredients.filter((s) => typeof s === "string");
  const text = parts.join(" ; ").trim();
  if (text.replace(/[\s;,]/g, "") === "") return "unknown";
  return PHOSPHATE_NAME_PATTERN.test(text) || PHOSPHATE_CODE_PATTERN.test(text) ? "present" : "absent";
}

export const ADDITIVE_PRESENTATION: Readonly<Record<AdditiveFlag, StatusPresentation>> = Object.freeze({
  present: { tone: "warning", icon: "caution", labelKey: "verdict.additive.present" },
  absent: { tone: "neutral", icon: "check", labelKey: "verdict.additive.absent" },
  unknown: { tone: "neutral", icon: "unknown", labelKey: "verdict.additive.unknown" },
});
