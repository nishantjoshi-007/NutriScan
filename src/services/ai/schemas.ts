/**
 * The contract between the app and the model. One zod schema per response type drives three
 * things: runtime validation of whatever the model returns, the JSON schema sent to Gemini as
 * `responseSchema` so the model is constrained to this shape, and the unit conventions the
 * prompts rely on (carried in `.describe()`).
 *
 * Units are pinned here and nowhere else (CLAUDE.md "Medical safety rules"):
 *   energy kcal · macros g · minerals mg (selenium mcg) · vitamins per field below.
 * The UI labels in ResultsScreen must match these descriptions.
 */
import { z } from "zod";

const nonNeg = z.number().min(0);
const kcal = nonNeg.describe("kilocalories (kcal)");
const grams = nonNeg.describe("grams (g)");
const mg = nonNeg.describe("milligrams (mg)");
const mcg = nonNeg.describe("micrograms (mcg)");
const iu = nonNeg.describe("international units (IU)");

export const LevelSchema = z.enum(["low", "moderate", "high"]);
export const SafetyFlagSchema = z.enum(["safe", "caution", "avoid"]);
export const DifficultySchema = z.enum(["easy", "medium", "hard"]);

export const MacrosSchema = z.object({
  protein: grams,
  carbs: grams,
  fat: grams,
  fiber: grams,
  sugar: grams,
});

export const VitaminsSchema = z.object({
  vitaminA: iu,
  vitaminC: mg,
  vitaminD: iu,
  vitaminE: mg,
  vitaminK: mcg,
  vitaminB1: mg,
  vitaminB2: mg,
  vitaminB3: mg,
  vitaminB6: mg,
  vitaminB12: mcg,
  folate: mcg,
});

export const MineralsSchema = z.object({
  calcium: mg,
  iron: mg,
  magnesium: mg,
  phosphorus: mg,
  potassium: mg,
  sodium: mg,
  zinc: mg,
  selenium: mcg,
});

export const RenalDietSchema = z.object({
  suitableForKidneyDisease: z.boolean(),
  overallSafetyFlag: SafetyFlagSchema.describe(
    "Final verdict for a CKD patient. Conservative: when unsure, caution or avoid."
  ),
  primaryConcerns: z.array(z.string()).max(5).describe("Top 2–3 reasons for the verdict"),
  potassiumLevel: LevelSchema,
  phosphorusLevel: LevelSchema,
  sodiumLevel: LevelSchema,
  proteinLevel: LevelSchema,
  recommendation: z.string().describe("Specific guidance for someone with kidney disease"),
  warnings: z.array(z.string()).max(8),
  modifications: z.string().describe("How to prepare or adjust this food for a renal diet"),
  antioxidants: z
    .object({
      hasAntioxidants: z.boolean(),
      types: z.array(z.string()).max(8),
      kidneyBenefits: z.array(z.string()).max(6),
    })
    .optional(),
  recommendedPortionGrams: nonNeg
    .nullable()
    .optional()
    .describe("Portion in grams that fits the remaining daily allowance, or null to advise avoiding"),
  additionalMinerals: z
    .object({
      oxalates: mg,
      purines: mg,
      chloride: mg,
      sulfur: mg,
    })
    .optional(),
  kidneySpecificInfo: z
    .object({
      isDialysisFriendly: z.boolean(),
      ckdStageRecommendations: z.string().describe("Guidance by CKD stage 1–5"),
      fluidContent: z.number().min(0).max(100).describe("Water content as a percentage of weight"),
      acidLoad: LevelSchema.describe("Dietary acid load (PRAL) category"),
    })
    .optional(),
});

/** Nutrition for a specific food and weight. Shared by photo and text analysis. */
export const NutritionResponseSchema = z.object({
  food: z.string().min(1).describe("Short food name"),
  calories: kcal,
  macros: MacrosSchema,
  vitamins: VitaminsSchema,
  minerals: MineralsSchema,
  renalDiet: RenalDietSchema,
  weight: grams.describe(
    "The analysed amount in grams. Echo the requested grams; if the request used another unit (ml, cup, piece…), set this to your gram estimate of that amount"
  ),
  confidence: z.number().min(0).max(1).describe("0–1 confidence in the identification and values"),
});
export type NutritionResponse = z.infer<typeof NutritionResponseSchema>;

/** Per-serving nutrition inside a recipe: same shape, weight and confidence optional. */
export const NutritionPerServingSchema = NutritionResponseSchema.extend({
  weight: grams.describe("Weight of ONE serving in grams (the analysed amount)"),
  confidence: z.number().min(0).max(1).optional(),
});

export const WeightEstimateResponseSchema = z.object({
  weight: nonNeg.describe("Estimated weight in grams"),
  foodType: z.string().min(1).describe("Identified food"),
  confidence: z.number().min(0).max(100).describe("Confidence as a percentage 0–100"),
  reasoning: z.string().describe("One or two sentences on how the weight was estimated"),
  volume: nonNeg.nullable().optional().describe("Estimated volume in cm³, or null"),
});

/** A mineral amount in one recipe serving; null when the model is unsure (never a guess dressed as 0). */
const perServingMg = (mineral: string) =>
  z.number().min(0).nullable().describe(`milligrams (mg) of ${mineral} in ONE serving, or null when you are not sure`);

export const RecipeSearchResultSchema = z.object({
  name: z.string().min(1),
  description: z.string().describe("One sentence emphasising kidney benefits"),
  cookingTime: z.string().describe('Total minutes as text, e.g. "25"'),
  difficulty: DifficultySchema,
  servings: z.number().int().min(1),
  cuisineType: z.string(),
  keyBenefits: z.array(z.string()).max(5),
  mainIngredients: z.array(z.string()).max(10),
  /**
   * Amounts for ONE serving. The list tag is worked out by the app from these numbers (verdict.ts
   * `servingVerdict`); the model gives no level, and a null amount makes the tag "Not checked".
   */
  estimatedNutrition: z.object({
    calories: kcal.describe("kcal per serving"),
    potassium_mg: perServingMg("potassium"),
    phosphorus_mg: perServingMg("phosphorus"),
    sodium_mg: perServingMg("sodium"),
  }),
});
export const RecipeSearchResponseSchema = z.object({
  recipes: z.array(RecipeSearchResultSchema).min(1).max(10),
});

export const RecipeDetailsResponseSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  servings: z.number().int().min(1),
  prepTime: z.string().describe("Minutes as text"),
  cookTime: z.string().describe("Minutes as text"),
  totalTime: z.string().describe("Minutes as text"),
  difficulty: DifficultySchema,
  cuisineType: z.string(),
  ingredients: z
    .array(
      z.object({
        name: z.string().min(1),
        amount: z.string().describe("Quantity with unit"),
        notes: z.string().nullable().optional().describe("Renal-diet note for this ingredient, or null"),
      })
    )
    .min(1),
  instructions: z.array(z.string()).min(1),
  renalModifications: z.array(z.string()),
  nutritionPerServing: NutritionPerServingSchema,
  tips: z.array(z.string()),
  storage: z.string(),
  variations: z.array(z.string()),
  kidneyFriendlyScore: z.number().int().min(1).max(10).optional().describe("1 = avoid, 10 = ideal for CKD"),
});
export type RecipeDetailsResponse = z.infer<typeof RecipeDetailsResponseSchema>;

// -------------------------------------------------------------------------------------------------
// AI boundary v2 (D-039, Phase 11 slice 5). The model recognises and explains; it never returns a
// verdict, a level, a score or a confidence. Numbers it gives are an unverified per-100 g estimate,
// used only when the food table has no match, and every one of them may be null ("not sure").

/**
 * The nine per-100 g values every estimate carries, built in one place so the keys, units and
 * physical limits cannot drift between the recognition, label and lookup responses. Each value is
 * null when the model is unsure. The upper bounds are physical limits per 100 g (energy of pure fat,
 * 100 g of anything, 100 g = 100,000 mg of a mineral), not plausibility checks: a value above them is
 * a broken answer, and the whole response is rejected. `about` finishes each value's description
 * ("<unit> <about>"): what the 100 g are of, and when to answer null.
 */
function per100gObject(about: string) {
  const value = (unit: string, max: number) => z.number().min(0).max(max).nullable().describe(`${unit} ${about}`);
  return z.object({
    kcal: value("kilocalories (kcal)", 900),
    protein_g: value("grams (g) of protein", 100),
    carbs_g: value("grams (g) of carbohydrate", 100),
    fat_g: value("grams (g) of fat", 100),
    potassium_mg: value("milligrams (mg) of potassium", 100_000),
    phosphorus_mg: value("milligrams (mg) of phosphorus", 100_000),
    sodium_mg: value("milligrams (mg) of sodium", 100_000),
    calcium_mg: value("milligrams (mg) of calcium", 100_000),
    magnesium_mg: value("milligrams (mg) of magnesium", 100_000),
  });
}

/** Keys and units match `ModelEstimatePer100g` in src/types/analysis.ts and the food table columns. */
export const ModelEstimatePer100gSchema = per100gObject(
  "per 100 g of the food as eaten, or null when you are not sure"
);

/**
 * Barcode gaps (D-060): the model's estimate, per 100 g of the product as sold, of the values the
 * label and Open Food Facts left empty. Same keys, units and physical limits as the recognition
 * estimate; every value may be null ("the ingredients do not support an estimate").
 */
export const LabelEstimatePer100gSchema = per100gObject(
  "per 100 g of the product as sold, estimated from the product information given; null when it does not support an estimate"
);
export type LabelEstimateKey = keyof z.infer<typeof LabelEstimatePer100gSchema>;

/**
 * The response for one barcode with gaps: only the missing keys are asked for, so the schema sent to
 * Gemini (and the one that validates the answer) has exactly those keys. Label values are not in it,
 * so the model cannot return, or change, them; zod strips any key it adds.
 */
export function labelEstimateResponseSchema(keys: readonly LabelEstimateKey[]) {
  const mask = Object.fromEntries(keys.map((k) => [k, true])) as Partial<Record<LabelEstimateKey, true>>;
  return z.object({
    estimatedPer100g: LabelEstimatePer100gSchema.pick(mask),
    // Which of the answers are a page's own number, not an estimate. Decides the source tag per value.
    valuesFromNotes: z
      .array(z.enum(keys as [LabelEstimateKey, ...LabelEstimateKey[]]))
      .max(keys.length)
      .optional()
      .describe(
        "The names of the values above that the web search notes state for this exact product per 100 g and that you copied as they are; empty when there are no notes or they give none"
      ),
  });
}
/** The full schema (every key), for fixtures and the eval. */
export const LabelEstimateResponseSchema = z.object({ estimatedPer100g: LabelEstimatePer100gSchema });
export type LabelEstimateResponse = { estimatedPer100g: Partial<Record<LabelEstimateKey, number | null>> };

/** What the model sees in a photo or reads in a description. Field order puts the reasoning before the numbers. */
export const RecognitionResponseSchema = z.object({
  dishNameEn: z.string().trim().min(1).max(80).describe("Most likely dish, as a short common English name"),
  dishNameGu: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .nullable()
    .describe("The same dish name in Gujarati script, or null when not asked for"),
  alternativeNames: z
    .array(z.string().trim().min(1).max(80))
    .max(5)
    .describe(
      "Up to 5 other names for this dish or close alternatives it could be: English names and Gujarati or Hindi names written in Latin letters; most likely first"
    ),
  ingredients: z
    .array(z.string().trim().min(1).max(60))
    .max(20)
    .describe("Main ingredients, visible or usual for this dish, in English, most prominent first"),
  portionReasoning: z.string().trim().max(300).describe("One sentence on how the amount was judged"),
  portionGrams: z
    .number()
    .min(0)
    .nullable()
    .describe("Weight in grams (g) of the whole amount shown or described, as eaten; null when you cannot tell"),
  per100g: ModelEstimatePer100gSchema,
});
export type RecognitionResponse = z.infer<typeof RecognitionResponseSchema>;

// -------------------------------------------------------------------------------------------------
// Typed "Ask AI" lookup (D-061): the food, the state its numbers describe, and per-100 g values the
// model found with Google Search (or, when the search fails, estimates from what it knows).

/** Matches `FoodState` in src/types/analysis.ts. */
export const FoodStateSchema = z.enum(["dry", "cooked", "as_eaten"]);

const LookupVariantSchema = z.object({
  state: FoodStateSchema.describe(
    "dry: raw and uncooked, as sold dry. cooked: the same food cooked plain (boiled or steamed, nothing added). as_eaten: a prepared dish, or a food eaten as it is"
  ),
  portionGrams: z
    .number()
    .min(0)
    .nullable()
    .describe(
      "Weight in grams (g) of one typical home serving in this state, or of the amount the user typed; null when unknown"
    ),
  per100g: per100gObject("per 100 g of the food in this state, or null when it was not found"),
});

/** Field order puts what the food is before its numbers. */
export const NutritionLookupResponseSchema = z.object({
  dishNameEn: z.string().trim().min(1).max(80).describe("The food, as a short common English name"),
  dishNameGu: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .nullable()
    .describe("The same name in Gujarati script, or null when not asked for"),
  ingredients: z
    .array(z.string().trim().min(1).max(60))
    .max(20)
    .describe("Main ingredients, in English, most prominent first"),
  variants: z
    .array(LookupVariantSchema)
    .min(1)
    .max(3)
    .describe(
      "One entry per state. A food sold dry and cooked in water before eating has two: dry and cooked. Anything else has one: as_eaten"
    ),
});
export type NutritionLookupResponse = z.infer<typeof NutritionLookupResponseSchema>;

/** Optional plain-language explanation of a verdict the app already computed. */
export const ExplanationResponseSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(800)
    .describe("Two or three short sentences of plain-language explanation; no new numbers, no advice"),
});

/**
 * JSON schema in the OpenAPI-3.0 subset that Gemini's `responseSchema` accepts
 * (type, format, description, nullable, enum, properties, required, items, min/max).
 * zod's own JSON Schema output is the source; the few keys Gemini rejects are stripped, and so is
 * the automatic ±(2^53 − 1) bound of an integer that sets none.
 */
export function toGeminiResponseSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: "openapi-3.0", io: "output" }) as Record<string, unknown>;
  return stripUnsupported(json) as Record<string, unknown>;
}

const UNSUPPORTED_KEYS = new Set(["$schema", "additionalProperties", "title", "default", "$id"]);

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (UNSUPPORTED_KEYS.has(k)) continue;
      // zod writes ±(2^53 − 1) as the bound of every `.int()` that sets none. It says nothing about
      // the value, and Gemini rejected the recipe search schema with it (HTTP 400, "too many states").
      if ((k === "maximum" || k === "minimum") && typeof v === "number" && Math.abs(v) >= Number.MAX_SAFE_INTEGER) {
        continue;
      }
      out[k] = stripUnsupported(v);
    }
    return out;
  }
  return node;
}

/** Human-readable unit summary for prompts, derived from the same descriptions. */
export const UNIT_GUIDE =
  "Units: calories in kcal; protein, carbs, fat, fiber, sugar in g; calcium, iron, magnesium, phosphorus, " +
  "potassium, sodium, zinc, oxalates, purines, chloride, sulfur in mg; selenium, vitamin K, vitamin B12 and " +
  "folate in mcg; vitamin A and vitamin D in IU; vitamins C, E, B1, B2, B3, B6 in mg. Numbers only, no unit strings.";
