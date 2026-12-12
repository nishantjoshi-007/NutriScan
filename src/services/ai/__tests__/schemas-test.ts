import { z } from "zod";
import nutritionFixture from "./fixtures/nutrition-rice-100g.json";
import imageFixture from "./fixtures/image-response.json";
import { textFromResponse } from "../geminiClient";
import {
  NutritionResponseSchema,
  RecipeDetailsResponseSchema,
  RecipeSearchResponseSchema,
  WeightEstimateResponseSchema,
  toGeminiResponseSchema,
} from "../schemas";

describe("toGeminiResponseSchema", () => {
  test("emits the OpenAPI subset Gemini accepts: no $schema, no additionalProperties, nullable flags", () => {
    const json = toGeminiResponseSchema(NutritionResponseSchema);
    const text = JSON.stringify(json);
    expect(json.type).toBe("object");
    expect(text).not.toContain("$schema");
    expect(text).not.toContain("additionalProperties");
    expect(text).not.toContain('"type":["');
    const renal = (json.properties as Record<string, Record<string, unknown>>).renalDiet;
    const portion = (renal.properties as Record<string, Record<string, unknown>>).recommendedPortionGrams;
    expect(portion.nullable).toBe(true);
    expect((renal.required as string[]).includes("recommendedPortionGrams")).toBe(false);
    expect((json.required as string[]).sort()).toEqual(
      ["calories", "confidence", "food", "macros", "minerals", "renalDiet", "vitamins", "weight"].sort()
    );
  });

  test("an integer keeps the bounds the schema sets; zod's automatic ±(2^53 − 1) bound is not sent", () => {
    const search = toGeminiResponseSchema(RecipeSearchResponseSchema) as never as {
      properties: { recipes: { items: { properties: Record<string, Record<string, unknown>> } } };
    };
    expect(search.properties.recipes.items.properties.servings).toEqual({ type: "integer", minimum: 1 });
    const details = toGeminiResponseSchema(RecipeDetailsResponseSchema) as never as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(details.properties.servings).toEqual({ type: "integer", minimum: 1 });
    expect(details.properties.kidneyFriendlyScore).toMatchObject({ type: "integer", minimum: 1, maximum: 10 });
    for (const schema of [search, details]) {
      expect(JSON.stringify(schema)).not.toContain(String(Number.MAX_SAFE_INTEGER));
    }
  });

  test("an integer with no bound of its own goes out with none; a bound it sets is the only one sent", () => {
    const props = (schema: z.ZodType) =>
      (toGeminiResponseSchema(schema) as { properties: Record<string, unknown> }).properties;
    expect(props(z.object({ n: z.number().int() })).n).toEqual({ type: "integer" });
    expect(props(z.object({ n: z.number().int().max(5) })).n).toEqual({ type: "integer", maximum: 5 });
    expect(props(z.object({ n: z.number().int().min(-5) })).n).toEqual({ type: "integer", minimum: -5 });
  });

  test("recipe search asks for nullable per-serving mg amounts, no levels; unit descriptions survive", () => {
    const json = toGeminiResponseSchema(RecipeSearchResponseSchema) as never as {
      properties: { recipes: { items: { properties: Record<string, Record<string, unknown>> } } };
    };
    const nutrition = json.properties.recipes.items.properties.estimatedNutrition as {
      properties: Record<string, { enum?: string[]; description?: string; nullable?: boolean }>;
    };
    expect(Object.keys(nutrition.properties).sort()).toEqual(
      ["calories", "phosphorus_mg", "potassium_mg", "sodium_mg"].sort()
    );
    for (const key of ["potassium_mg", "phosphorus_mg", "sodium_mg"]) {
      expect(nutrition.properties[key].nullable).toBe(true);
      expect(nutrition.properties[key].description).toMatch(/milligrams \(mg\).*ONE serving/);
      expect(nutrition.properties[key].enum).toBeUndefined();
    }
    expect(nutrition.properties.calories.description).toMatch(/kcal/);
  });
});

describe("runtime validation", () => {
  test("weight estimate rejects out-of-range confidence", () => {
    expect(
      WeightEstimateResponseSchema.safeParse({ weight: 10, foodType: "x", confidence: 140, reasoning: "" }).success
    ).toBe(false);
    expect(
      WeightEstimateResponseSchema.safeParse({ weight: 10, foodType: "x", confidence: 40, reasoning: "" }).success
    ).toBe(true);
  });

  test("nutrition rejects an unknown safety flag", () => {
    const base = {
      food: "x",
      calories: 1,
      macros: { protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 },
      vitamins: Object.fromEntries(
        [
          "vitaminA",
          "vitaminC",
          "vitaminD",
          "vitaminE",
          "vitaminK",
          "vitaminB1",
          "vitaminB2",
          "vitaminB3",
          "vitaminB6",
          "vitaminB12",
          "folate",
        ].map((k) => [k, 0])
      ),
      minerals: Object.fromEntries(
        ["calcium", "iron", "magnesium", "phosphorus", "potassium", "sodium", "zinc", "selenium"].map((k) => [k, 0])
      ),
      weight: 100,
      confidence: 0.5,
      renalDiet: {
        suitableForKidneyDisease: true,
        overallSafetyFlag: "mostly fine",
        primaryConcerns: [],
        potassiumLevel: "low",
        phosphorusLevel: "low",
        sodiumLevel: "low",
        proteinLevel: "low",
        recommendation: "",
        warnings: [],
        modifications: "",
      },
    };
    const result = NutritionResponseSchema.safeParse(base);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path.join(".")).toBe("renalDiet.overallSafetyFlag");
  });

  test("recipe details requires at least one ingredient and instruction", () => {
    const r = RecipeDetailsResponseSchema.safeParse({ name: "x", ingredients: [], instructions: [] });
    expect(r.success).toBe(false);
  });
});

describe("real responses captured from gemini-3.5-flash-lite / gemini-3.1-flash-lite-image (2026-10-11)", () => {
  test("a live nutrition response for 100 g rice validates", () => {
    const result = NutritionResponseSchema.safeParse(nutritionFixture);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.weight).toBe(100);
      expect(result.data.renalDiet.overallSafetyFlag).toBe("safe");
    }
  });

  test("a live image response carries exactly one inlineData part and no text", () => {
    const parts = imageFixture.candidates[0].content.parts as { inlineData?: { mimeType: string } }[];
    expect(parts.filter((p) => p.inlineData)).toHaveLength(1);
    expect(parts[0].inlineData?.mimeType).toBe("image/jpeg");
    // textFromResponse must reject it: there is no JSON text to parse in an image reply
    expect(() => textFromResponse(imageFixture as never)).toThrow(
      expect.objectContaining({ kind: "invalid_response" })
    );
  });
});
