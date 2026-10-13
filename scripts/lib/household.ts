/**
 * Household recipe arithmetic (data/household-recipes.yaml): per-100 g of the cooked dish from
 * weighed ingredients. Pure; the build and its test share it.
 */
import { NUTRIENT_KEYS, type Nutrients } from "../../src/services/db/foodSchema";

export interface RecipeIngredient {
  /** Per-100 g values of the ingredient as stored in the table. */
  per100g: Nutrients;
  grams: number;
}

/**
 * total = Σ ingredient value × grams / 100; per100 = total / cookedWeight × 100.
 * A nutrient is null if any ingredient's value for it is null (unknown never becomes 0).
 * `cookedWeightG` defaults to the sum of ingredient grams (no water gained or lost).
 */
export function recipePer100g(ingredients: readonly RecipeIngredient[], cookedWeightG?: number | null): Nutrients {
  if (ingredients.length === 0) throw new Error("A recipe needs at least one ingredient");
  for (const ing of ingredients) {
    if (!(Number.isFinite(ing.grams) && ing.grams > 0))
      throw new Error(`Ingredient grams must be > 0, got ${ing.grams}`);
  }
  const weight = cookedWeightG ?? ingredients.reduce((sum, i) => sum + i.grams, 0);
  if (!(Number.isFinite(weight) && weight > 0)) throw new Error(`cooked_weight_g must be > 0, got ${weight}`);
  const out = {} as Nutrients;
  for (const key of NUTRIENT_KEYS) {
    let total: number | null = 0;
    for (const ing of ingredients) {
      const v = ing.per100g[key];
      if (v === null || total === null) {
        total = null;
        break;
      }
      total += (v * ing.grams) / 100;
    }
    out[key] = total === null ? null : roundSig((total / weight) * 100);
  }
  return out;
}

/** Four significant figures: enough for any nutrient, small enough for the file. */
export function roundSig(value: number): number {
  return value === 0 ? 0 : Number(value.toPrecision(4));
}
