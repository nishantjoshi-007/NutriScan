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

export interface ModelEstimate {
  /** Dish name as the model read it (EN); shown with the estimate flag. */
  dishName: string;
  per100g: ModelEstimatePer100g;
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
