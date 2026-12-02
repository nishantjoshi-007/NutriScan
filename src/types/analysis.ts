import type { Amount } from "../utils/verdict";

/**
 * What the model may contribute to an analysis (D-039): recognition, a portion guess and an
 * explanation. Numbers from the model are an *unverified estimate*, shown only when no food-table
 * match exists, always flagged as such, and never called "verified". Nutrient keys and units follow
 * `src/services/db/foodSchema.ts` (per 100 g, mg unless the key says otherwise).
 */
export interface ModelEstimatePer100g {
  kcal: Amount;
  protein_g: Amount;
  carbs_g: Amount;
  fat_g: Amount;
  potassium_mg: Amount;
  phosphorus_mg: Amount;
  sodium_mg: Amount;
  calcium_mg: Amount;
  magnesium_mg: Amount;
}

/**
 * Where one per-100 g value came from (D-060, barcode flow):
 * - `label`: printed on the package (exact, as Open Food Facts has it);
 * - `off_estimate`: Open Food Facts' estimate from the ingredient list (CIQUAL), used only where the
 *   label has no value;
 * - `ai_estimate`: the model's estimate from the ingredient list, anchored on the label values, used
 *   only where neither of the above has one;
 * - `unknown`: no layer could give a value; the amount is null and renders "Not available".
 * The two estimates render with "≈" and a source tag; the verdict runs on the mixed set.
 */
export type NutrientSource = "label" | "off_estimate" | "ai_estimate" | "unknown";

/** One per-100 g value with its source. `unknown` always carries a null amount. */
export interface SourcedAmount {
  amount: Amount;
  source: NutrientSource;
}

/**
 * What state the per-100 g numbers describe (D-061). Dry pulses, rice and pasta weigh about a third
 * of their cooked weight, so 100 g dry carries about three times the potassium of 100 g cooked: the
 * state is always shown with the numbers and never assumed.
 * - `dry`: raw and uncooked, as sold dry (pulses, lentils, rice, pasta, grains, flour);
 * - `cooked`: the same food cooked plain (boiled or steamed, nothing added);
 * - `as_eaten`: a prepared dish, or a food eaten as it is (fruit, bread, yogurt).
 */
export type FoodState = "dry" | "cooked" | "as_eaten";

/**
 * How the model got its numbers (D-061): `web` from a Google Search grounded lookup, `memory` from
 * what the model knows. Both are unverified estimates and render with "≈"; absent on estimates saved
 * before D-061 and on photo, recipe and barcode estimates (memory, or the label).
 */
export type EstimateBasis = "web" | "memory";

/** A web page the grounded lookup drew on. Shown by title only. */
export interface WebSource {
  title: string;
  uri: string;
}

export interface ModelEstimate {
  /** Dish name as the model read it (EN); shown with the estimate flag. */
  dishName: string;
  per100g: ModelEstimatePer100g;
  /** Typed "Ask AI" lookups only (D-061): the state these numbers describe. */
  state?: FoodState;
  /** Typed "Ask AI" lookups only (D-061): where the model got the numbers. */
  basis?: EstimateBasis;
  /**
   * Barcode flow only (D-060): the source of each value in `per100g`. Absent for camera, text and
   * recipe estimates (the whole set is the model's) and for barcode checks saved before D-060 (the
   * whole set is the label's). The numbers stay in `per100g`, so code that only needs numbers is unchanged.
   */
  per100gSources?: Partial<Record<keyof ModelEstimatePer100g, NutrientSource>>;
  /** Ingredient list as the model read it, for the phosphate-additive flag. */
  ingredients: string[];
  /** Portion guess in grams, or null when the model could not tell. */
  portionGrams: Amount;
}

/** One candidate the user can confirm: a food-table row, or the model's own reading when nothing matched. */
export interface DishCandidate {
  /** Food-table id (`fndds:…`, `indb:…`, `household:…`) or null for an unmatched model reading. */
  foodId: string | null;
  nameEn: string;
  nameGu: string | null;
  /** "reference" / "uncurated" / "household" from the table; "model" for an unmatched reading. */
  quality: "reference" | "uncurated" | "household" | "model";
  /** Why this candidate is offered (matched alias, model label, barcode). Dev/debug and the source line. */
  matchedBy: string;
}
