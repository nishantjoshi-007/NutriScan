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
 * - `ai_estimate`: the model's estimate from the ingredient list and, when a web search found pages
 *   about the product, from those pages; anchored on the label values, used only where neither of the
 *   above has one;
 * - `label_dv`: worked out from the label's % Daily Value by USDA FoodData Central (mostly
 *   phosphorus): label data, but rounded to the label's % steps, so it is shown as an estimate and
 *   sits just under the printed values;
 * - `ai_guess`: the model's estimate with no ingredient list and no web page behind it, only the
 *   product's name, brand and category. The weakest layer: it has its own tag so it is never read as
 *   an estimate that rests on the product's own data;
 * - `unknown`: no layer could give a value; the amount is null and renders "Not available".
 * The estimates render with "≈" and a source tag; the verdict runs on the mixed set.
 */
export type NutrientSource = "label" | "label_dv" | "off_estimate" | "ai_estimate" | "ai_guess" | "unknown";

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
  /**
   * What the phosphate-additive flag reads: the ingredient list as the model read it, or for a barcode
   * product the label's ingredient text followed by the additive codes Open Food Facts parsed.
   */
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

/** A typed "Ask AI" estimate (D-061): it always says which state it describes and where it came from. */
export type LookupEstimate = ModelEstimate & { state: FoodState; basis: EstimateBasis };

/**
 * A typed "Ask AI" answer (D-061), as `nutritionLookupService` returns it and as it travels to
 * Portion in navigation params. The sources and Google's search chip are shown with the fresh answer
 * and never stored.
 */
export interface NutritionLookup {
  dishNameEn: string;
  /** Gujarati script, when the app is in Gujarati and the model gave one. */
  dishNameGu: string | null;
  /**
   * One estimate per state, dry before cooked before as-eaten. Empty when the model found no value
   * at all (the screen says so; nothing is shown as a number).
   */
  estimates: LookupEstimate[];
  /**
   * Index into `estimates` to start on: the state the typed text names, or a lone as-eaten estimate.
   * Null otherwise; the user picks, and the app never assumes dry or cooked.
   */
  preselected: number | null;
  /** Where every estimate of this answer came from. */
  basis: EstimateBasis;
  /** The sites the search drew on, by name ("usda.gov"); empty for "memory". Names only: no links are kept. */
  sources: string[];
  /** Google's Search Suggestions chip (HTML + CSS), whenever the search call returned one, or null. */
  searchSuggestionHtml: string | null;
}
