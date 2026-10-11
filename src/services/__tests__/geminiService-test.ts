import axios from "axios";
import geminiService from "../geminiService";
import { CKD_DAILY_LIMITS } from "../../constants/ckdLimits";

jest.mock("axios");
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), EncodingType: { Base64: "base64" } }));
jest.mock("../foodLogService", () => ({
  __esModule: true,
  default: {
    getFoodLogForDate: jest.fn().mockResolvedValue({
      date: "2026-10-11",
      entries: [],
      totalNutrients: { calories: 500, potassium: 800, phosphorus: 200, sodium: 600, weight: 0 },
    }),
  },
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;

const minimalNutritionObject = {
  food: "rice",
  calories: 130,
  macros: { protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4 },
  vitamins: {},
  minerals: { potassium: 35, phosphorus: 43, sodium: 1 },
  renalDiet: { overallSafetyFlag: "safe" },
  weight: 100,
  confidence: 0.9,
};

describe("GeminiService daily limits", () => {
  afterEach(() => {
    geminiService.setDailyLimits({ ...CKD_DAILY_LIMITS });
    jest.clearAllMocks();
  });

  test("getDailyLimits() starts from the shared CKD_DAILY_LIMITS", () => {
    expect(geminiService.getDailyLimits()).toEqual(CKD_DAILY_LIMITS);
  });

  test("setDailyLimits() overrides the instance copy without mutating the shared constant", () => {
    geminiService.setDailyLimits({ sodium: 1500 });
    expect(geminiService.getDailyLimits().sodium).toBe(1500);
    expect(CKD_DAILY_LIMITS.sodium).toBe(2000);
  });

  test("analyzeFoodFromText() builds the remaining-allowance context from the shared limits", async () => {
    mockedAxios.post.mockResolvedValue({
      data: { candidates: [{ content: { parts: [{ text: JSON.stringify(minimalNutritionObject) }] } }] },
    });

    const result = await geminiService.analyzeFoodFromText("rice", 100);

    expect(result.food).toBe("rice");
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    const requestBody = mockedAxios.post.mock.calls[0][1] as { contents: { parts: { text: string }[] }[] };
    const prompt = requestBody.contents[0].parts[0].text;
    expect(prompt).toContain("Potassium: 800/2000 mg");
    expect(prompt).toContain("Phosphorus: 200/800 mg");
    expect(prompt).toContain("Sodium: 600/2000 mg");
  });
});
