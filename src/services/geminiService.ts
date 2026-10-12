import { File } from "expo-file-system";
import { NutritionData, RecipeSearchResult, RecipeDetails } from "../types/nutrition";
import { WeightEstimate, DailyNutritionContext } from "../types/services";
import { CKD_DAILY_LIMITS, DailyLimits } from "../constants/ckdLimits";
import i18n from "../i18n/i18n";
import foodLogService from "./foodLogService";
import { logger } from "../utils/logger";
import { toLocalDateString } from "../utils/date";
import { generateJson } from "./ai/geminiClient";
import {
  NutritionResponse,
  NutritionResponseSchema,
  RecipeDetailsResponse,
  RecipeDetailsResponseSchema,
  RecipeSearchResponseSchema,
  UNIT_GUIDE,
  WeightEstimateResponseSchema,
} from "./ai/schemas";

/**
 * Gemini-backed analysis. Every call goes through `generateJson`, which constrains the model to a
 * zod-derived schema and validates the reply; failures surface as `AiError` (see ./ai/errors).
 *
 * Every analysis prompt is prefixed with today's food-log totals so the model can suggest a portion
 * that fits the remaining daily allowance (limits from ../constants/ckdLimits, overridable per user).
 */
export class GeminiService {
  private static instance: GeminiService;

  private dailyLimits: DailyLimits = { ...CKD_DAILY_LIMITS };

  public static getInstance(): GeminiService {
    if (!GeminiService.instance) {
      GeminiService.instance = new GeminiService();
    }
    return GeminiService.instance;
  }

  // ---------------------------------------------------------------------------------------------
  // Daily limits (per-user override lands later; see decisions D-020)

  public setDailyLimits(limits: Partial<DailyLimits>): void {
    this.dailyLimits = { ...this.dailyLimits, ...limits };
    logger.debug("Updated daily limits:", this.dailyLimits);
  }

  public getDailyLimits(): DailyLimits {
    return { ...this.dailyLimits };
  }

  /**
   * Today's intake and what is left of the daily limits, or null when the food log cannot be read.
   * Never substitute zeros: "nothing eaten today" would let the model recommend a full portion to
   * someone who may already be at their potassium limit (D-037).
   */
  private async getTodayNutritionContext(): Promise<DailyNutritionContext | null> {
    const limits = this.dailyLimits;
    try {
      const todayLog = await foodLogService.getFoodLogForDate(toLocalDateString());
      const currentIntake = {
        calories: todayLog.totalNutrients.calories,
        potassium: todayLog.totalNutrients.potassium,
        phosphorus: todayLog.totalNutrients.phosphorus,
        sodium: todayLog.totalNutrients.sodium,
      };
      return {
        currentIntake,
        recommendedLimits: limits,
        remaining: {
          calories: Math.max(0, limits.calories - currentIntake.calories),
          potassium: Math.max(0, limits.potassium - currentIntake.potassium),
          phosphorus: Math.max(0, limits.phosphorus - currentIntake.phosphorus),
          sodium: Math.max(0, limits.sodium - currentIntake.sodium),
        },
      };
    } catch (error) {
      logger.error("Error getting nutrition context:", error);
      return null;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Prompt fragments

  private async getPersonalizedPortionInstructions(): Promise<string> {
    const c = await this.getTodayNutritionContext();
    if (!c) {
      const l = this.dailyLimits;
      return `
PORTION RECOMMENDATION CONTEXT:
Today's intake is UNAVAILABLE (the food log could not be read). Do NOT assume nothing has been eaten today.
Daily limits: calories ${l.calories} kcal, potassium ${l.potassium} mg, phosphorus ${l.phosphorus} mg, sodium ${l.sodium} mg.
For recommendedPortionGrams give a conservative single-meal portion that keeps this food within roughly one third
of each daily limit, prioritising the most restrictive nutrient; use null when no safe portion exists.
`;
    }
    return `
PERSONALIZED PORTION RECOMMENDATION CONTEXT:
Today's Current Intake:
- Calories: ${c.currentIntake.calories}/${c.recommendedLimits.calories} kcal
- Potassium: ${c.currentIntake.potassium}/${c.recommendedLimits.potassium} mg
- Phosphorus: ${c.currentIntake.phosphorus}/${c.recommendedLimits.phosphorus} mg
- Sodium: ${c.currentIntake.sodium}/${c.recommendedLimits.sodium} mg

Remaining Daily Allowance:
- Calories: ${c.remaining.calories} kcal
- Potassium: ${c.remaining.potassium} mg
- Phosphorus: ${c.remaining.phosphorus} mg
- Sodium: ${c.remaining.sodium} mg

INSTRUCTIONS FOR recommendedPortionGrams:
1. Calculate the portion size from the user's REMAINING daily allowance.
2. Prioritise the MOST RESTRICTIVE nutrient (least remaining allowance).
3. Leave room for other meals today.
4. Guidance: >50% remaining → standard portion; 25–50% → moderate; 10–25% → small; <10% → very small or null (avoid).
Example: potassium remaining 800 mg and the food has 200 mg K per 100 g → up to 400 g; but if sodium remaining is 300 mg
and the food has 150 mg Na per 100 g → limit to 200 g. Use the smaller.
`;
  }

  private getLanguageInstructions(): string {
    if (i18n.language === "gu") {
      return `
IMPORTANT: In the "renalDiet" section write these fields in Gujarati (ગુજરાતી), using appropriate medical and
nutritional terminology (કિડની = kidney, મીઠું = salt, પ્રોટીન = protein, આહાર = diet, પાણી = water):
"recommendation", every entry of "warnings" and "primaryConcerns", "modifications", and
"kidneySpecificInfo.ckdStageRecommendations". All numbers and enum values stay as specified by the schema.
`;
    }
    return `Write all free-text fields in English.`;
  }

  private kidneyGuidelines(): string {
    return `
IMPORTANT GUIDELINES FOR KIDNEY DISEASE ASSESSMENT:
1. Even if potassium, phosphorus and sodium are low or moderate, set overallSafetyFlag to "caution" or "avoid" when:
   - oxalates exceed 50 mg (kidney stone risk) or purines exceed 150 mg (gout / stone risk)
   - the food is processed with additives harmful to kidneys, or has hidden phosphorus additives
   - the food has a high acid load or interferes with common kidney medications
2. overallSafetyFlag is the FINAL verdict regardless of individual nutrient levels.
3. primaryConcerns lists the top 2–3 reasons for the verdict.
4. Be conservative: when unsure, err on the side of caution for kidney patients.
5. Consider cumulative effects and preparation methods.
Also cover: antioxidants useful for kidney health (lycopene, anthocyanins, quercetin…), oxalate and purine content,
acid load, dialysis suitability and stage-specific CKD recommendations.
${UNIT_GUIDE}
Return only the JSON object described by the response schema.
`;
  }

  // ---------------------------------------------------------------------------------------------
  // Mapping model output → app types

  private toNutritionData(r: NutritionResponse | RecipeDetailsResponse["nutritionPerServing"]): NutritionData {
    const { recommendedPortionGrams, ...renal } = r.renalDiet;
    return {
      food: r.food,
      calories: r.calories,
      macros: r.macros,
      vitamins: r.vitamins,
      minerals: r.minerals,
      renalDiet: {
        ...renal,
        recommendedPortionGrams: recommendedPortionGrams ?? undefined,
      },
      weight: r.weight,
      confidence: r.confidence,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Public API

  async analyzeFood(imageBase64: string, weight: number): Promise<NutritionData> {
    const prompt = `
Analyze this food image and provide detailed nutrition information for ${weight} grams of this food.
Be as accurate as possible from the visual appearance and the specified weight; use standard food composition data.
${this.getLanguageInstructions()}
${await this.getPersonalizedPortionInstructions()}
${this.kidneyGuidelines()}
`;
    const result = await generateJson({ schema: NutritionResponseSchema, prompt, image: { base64: imageBase64 } });
    return this.toNutritionData({ ...result, weight: result.weight || weight });
  }

  async analyzeFoodFromText(foodDescription: string, weight: number, unit: string = "g"): Promise<NutritionData> {
    const unitNote =
      unit === "g"
        ? `Set "weight" to ${weight}.`
        : `The amount is given in "${unit}", not grams: estimate how many grams ${weight} ${unit} of this food weighs, analyse that amount, and set "weight" to your gram estimate.`;
    const prompt = `
Analyze the food "${foodDescription}" and provide detailed nutrition information for ${weight} ${unit} of this food.
${unitNote} For liquids, consider density and typical nutritional content per ml. Use standard nutritional databases
and food composition data. Set "food" to a short, clean name for the food (not the user's raw text).
${this.getLanguageInstructions()}
${await this.getPersonalizedPortionInstructions()}
${this.kidneyGuidelines()}
`;
    const result = await generateJson({ schema: NutritionResponseSchema, prompt });
    // For gram requests trust the request; for other units the model's gram estimate is the weight.
    return this.toNutritionData({ ...result, weight: unit === "g" ? weight : result.weight });
  }

  async estimateWeightFromImage(imageUri: string, foodType?: string): Promise<WeightEstimate> {
    const base64 = await new File(imageUri).base64();
    const languageInstruction =
      i18n.language === "gu" ? "Write the reasoning in Gujarati (ગુજરાતી)." : "Write the reasoning in English.";
    const hint = foodType ? `The user believes this is: ${foodType}.` : "";
    const prompt = `
Analyze this food image and estimate the weight of the food shown, in grams.
Consider food density and composition, visual appearance (ripeness, size), typical weight ranges for this food type,
and any scale indicators in the image (plates, cutlery, hands). ${hint}
Give the identified food, your confidence as a percentage, one or two sentences of reasoning, and the estimated
volume in cm³ if you can judge it (otherwise null). ${languageInstruction}
Return only the JSON object described by the response schema.
`;
    const r = await generateJson({ schema: WeightEstimateResponseSchema, prompt, image: { base64 } });
    return {
      weight: Math.round(r.weight),
      confidence: r.confidence / 100,
      detectedFood: r.foodType,
      reasoning: r.reasoning,
      volume: r.volume ?? undefined,
    };
  }

  async searchRenalFriendlyRecipes(searchQuery: string): Promise<RecipeSearchResult[]> {
    const prompt = `
Search for kidney-friendly recipes based on this query: "${searchQuery}"
${this.getLanguageInstructions()}
${await this.getPersonalizedPortionInstructions()}

Only provide recipes that are SPECIFICALLY BENEFICIAL and SAFE for people with Chronic Kidney Disease (CKD):
- LOW potassium (under 200 mg per serving), LOW phosphorus (under 150 mg per serving), LOW sodium (under 300 mg per serving)
- Moderate to low protein, appropriate for CKD stages 3–4
- Avoid high-potassium fruits/vegetables (bananas, oranges, potatoes, tomatoes, spinach), processed foods, and large amounts
  of nuts, seeds or dairy
- Prefer kidney-protective ingredients (cauliflower, cabbage, bell peppers, apples, berries) and cooking methods that reduce
  potassium/phosphorus (boiling, leaching)
Provide 6–10 recipes. Include traditional dishes from the requested cuisine if specified, modified for a renal diet.
renalFriendliness should be "excellent" or "good"; use "fair" only if nothing better exists for the query.
Only include recipes a nephrologist would approve. Return only the JSON object described by the response schema.
`;
    const result = await generateJson({ schema: RecipeSearchResponseSchema, prompt });
    return result.recipes;
  }

  async getRecipeDetails(recipeName: string, servings: number = 4): Promise<RecipeDetails> {
    const prompt = `
Provide detailed recipe information and a complete per-serving nutrition analysis for "${recipeName}" (${servings} servings).
The recipe must be optimised for people with Chronic Kidney Disease (CKD): every ingredient and modification should support
kidney health and be safe for CKD patients. Set "servings" to ${servings}, and set nutritionPerServing.weight to the
weight in grams of one serving.
${this.getLanguageInstructions()}
${await this.getPersonalizedPortionInstructions()}
${this.kidneyGuidelines()}
kidneyFriendlyScore: 10 = extremely kidney-friendly (very low K/P/Na, appropriate protein, protective ingredients);
7–9 = very good; 5–6 = acceptable with portion control; 3–4 = use with caution; 1–2 = not recommended for CKD.
`;
    const r = await generateJson({ schema: RecipeDetailsResponseSchema, prompt });
    return {
      name: r.name,
      description: r.description,
      servings: r.servings,
      prepTime: r.prepTime,
      cookTime: r.cookTime,
      totalTime: r.totalTime,
      difficulty: r.difficulty,
      cuisineType: r.cuisineType,
      ingredients: r.ingredients.map((i) => ({ name: i.name, amount: i.amount, notes: i.notes ?? undefined })),
      instructions: r.instructions,
      renalModifications: r.renalModifications,
      nutritionPerServing: this.toNutritionData(r.nutritionPerServing),
      tips: r.tips,
      storage: r.storage,
      variations: r.variations,
      kidneyFriendlyScore: r.kidneyFriendlyScore,
    };
  }
}

export default GeminiService.getInstance();
