import { CKD_DAILY_LIMITS } from "../../constants/ckdLimits";
import { AiError } from "../ai/errors";
import { retryPolicy } from "../ai/geminiClient";
import geminiService from "../geminiService";

jest.mock("expo-file-system", () => ({
  __esModule: true,
  // Minimal fake of the SDK 57 object API: the service only reads a photo as base64.
  File: class {
    readonly uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join("");
    }
    async base64(): Promise<string> {
      return "QUJD";
    }
  },
}));

const minimalNutrition = {
  food: "Rice",
  calories: 130,
  macros: { protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0.1 },
  vitamins: {
    vitaminA: 0,
    vitaminC: 0,
    vitaminD: 0,
    vitaminE: 0,
    vitaminK: 0,
    vitaminB1: 0.02,
    vitaminB2: 0.01,
    vitaminB3: 0.4,
    vitaminB6: 0.09,
    vitaminB12: 0,
    folate: 3,
  },
  minerals: {
    calcium: 10,
    iron: 0.2,
    magnesium: 12,
    phosphorus: 43,
    potassium: 35,
    sodium: 1,
    zinc: 0.5,
    selenium: 7.5,
  },
  renalDiet: {
    suitableForKidneyDisease: true,
    overallSafetyFlag: "safe",
    primaryConcerns: [],
    potassiumLevel: "low",
    phosphorusLevel: "low",
    sodiumLevel: "low",
    proteinLevel: "low",
    recommendation: "Fine in normal portions.",
    warnings: [],
    modifications: "None needed.",
    recommendedPortionGrams: null,
  },
  weight: 100,
  confidence: 0.9,
};

function okResponse(payload: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  } as unknown as Response;
}

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

beforeAll(() => {
  retryPolicy.baseDelayMs = 0;
  process.env.EXPO_PUBLIC_GEMINI_API = "test-key";
});

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  geminiService.setDailyLimits({ ...CKD_DAILY_LIMITS });
});

describe("daily limits", () => {
  test("default to the shared constant and can be overridden without mutating it", () => {
    expect(geminiService.getDailyLimits()).toEqual(CKD_DAILY_LIMITS);
    geminiService.setDailyLimits({ sodium: 1500 });
    expect(geminiService.getDailyLimits().sodium).toBe(1500);
    expect(CKD_DAILY_LIMITS.sodium).toBe(2000);
  });
});

describe("analyzeFoodFromText", () => {
  test("sends a schema-constrained request with the daily limits (no intake totals) and returns typed data", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(minimalNutrition));

    const data = await geminiService.analyzeFoodFromText("rice", 100);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("gemini-3.5-flash-lite:generateContent");
    expect(url).not.toContain("key=");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(init.body as string);
    expect(body.contents[0].parts[0].text).toContain("potassium 2000 mg");
    expect(body.contents[0].parts[0].text).not.toMatch(/Current Intake|Remaining Daily Allowance/i);
    const fmt = body.generationConfig.responseFormat.text;
    expect(fmt.mimeType).toBe("APPLICATION_JSON");
    expect(fmt.schema.type).toBe("object");
    expect(fmt.schema.required).toContain("renalDiet");
    expect(JSON.stringify(fmt.schema)).not.toContain("additionalProperties");

    expect(data.food).toBe("Rice");
    expect(data.renalDiet.overallSafetyFlag).toBe("safe");
    expect(data.renalDiet.recommendedPortionGrams).toBeUndefined();
  });

  test("never sends today's intake, and says it is not provided rather than zero", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(minimalNutrition));

    await geminiService.analyzeFoodFromText("rice", 100);

    const prompt = JSON.parse(fetchMock.mock.calls[0][1].body as string).contents[0].parts[0].text as string;
    expect(prompt).toContain("Today's intake is NOT PROVIDED");
    expect(prompt).not.toContain("Potassium: 0/");
    expect(prompt).not.toContain("Current Intake");
  });

  test("rejects a response that fails the schema instead of returning a default", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ ...minimalNutrition, renalDiet: { overallSafetyFlag: "yes" } }));
    await expect(geminiService.analyzeFoodFromText("rice", 100)).rejects.toMatchObject<Partial<AiError>>({
      name: "AiError",
      kind: "invalid_response",
    });
  });
});

describe("analyzeFood (vision)", () => {
  test("attaches the image as inlineData", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(minimalNutrition));
    await geminiService.analyzeFood("QUJD", 150);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.contents[0].parts[1].inlineData).toEqual({ mimeType: "image/jpeg", data: "QUJD" });
  });
});

describe("estimateWeightFromImage", () => {
  test("maps percent confidence to 0–1 and null volume to undefined", async () => {
    fetchMock.mockResolvedValueOnce(
      okResponse({ weight: 182.4, foodType: "Apple", confidence: 85, reasoning: "Medium apple.", volume: null })
    );
    const est = await geminiService.estimateWeightFromImage("file:///photo.jpg");
    expect(est).toEqual({
      weight: 182,
      confidence: 0.85,
      detectedFood: "Apple",
      reasoning: "Medium apple.",
      volume: undefined,
    });
  });
});

describe("recipes", () => {
  test("search unwraps the recipes array", async () => {
    fetchMock.mockResolvedValueOnce(
      okResponse({
        recipes: [
          {
            name: "Cabbage sabzi",
            description: "Low potassium.",
            cookingTime: "20",
            difficulty: "easy",
            servings: 2,
            cuisineType: "Gujarati",
            renalFriendliness: "excellent",
            keyBenefits: ["low K"],
            mainIngredients: ["cabbage"],
            estimatedNutrition: { calories: 120, potassium_mg: 140, phosphorus_mg: null, sodium_mg: 95 },
          },
        ],
      })
    );
    const recipes = await geminiService.searchRenalFriendlyRecipes("gujarati");
    expect(recipes).toHaveLength(1);
    expect(recipes[0].estimatedNutrition).toEqual({
      calories: 120,
      potassium_mg: 140,
      phosphorus_mg: null,
      sodium_mg: 95,
    });
  });

  test("the search prompt carries no mg thresholds; the model is asked for amounts, not levels", async () => {
    fetchMock.mockResolvedValueOnce(
      okResponse({
        recipes: [
          {
            name: "Cabbage sabzi",
            description: "",
            cookingTime: "20",
            difficulty: "easy",
            servings: 2,
            cuisineType: "Gujarati",
            renalFriendliness: "good",
            keyBenefits: [],
            mainIngredients: [],
            estimatedNutrition: { calories: 120, potassium_mg: 140, phosphorus_mg: 60, sodium_mg: 95 },
          },
        ],
      })
    );
    await geminiService.searchRenalFriendlyRecipes("cabbage");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    const prompt: string = body.contents[0].parts.map((p: { text?: string }) => p.text ?? "").join("\n");
    expect(prompt).not.toMatch(/under \d+ ?mg|< ?\d+ ?mg|\b(200|150|300) mg per serving/);
    expect(prompt).not.toMatch(/\bLOW potassium/);
  });

  test("a recipe search answer with level words instead of amounts is rejected", async () => {
    fetchMock.mockResolvedValue(
      okResponse({
        recipes: [
          {
            name: "Cabbage sabzi",
            description: "",
            cookingTime: "20",
            difficulty: "easy",
            servings: 2,
            cuisineType: "Gujarati",
            renalFriendliness: "good",
            keyBenefits: [],
            mainIngredients: [],
            estimatedNutrition: { calories: 120, potassium: "low", phosphorus: "low", sodium: "low" },
          },
        ],
      })
    );
    await expect(geminiService.searchRenalFriendlyRecipes("cabbage")).rejects.toMatchObject({
      kind: "invalid_response",
    });
  });
});
