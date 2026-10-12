import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import "../../i18n/i18n";
import ResultsScreen from "../ResultsScreen";
import gemini from "../../services/geminiService";
import searchHistoryService from "../../services/searchHistoryService";
import foodLogService from "../../services/foodLogService";
import { generateFoodImage } from "../../services/imageGenerationService";
import { toLocalDateString } from "../../utils/date";

jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { analyzeFood: jest.fn(), analyzeFoodFromText: jest.fn() },
}));
jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: {
    saveSearch: jest.fn().mockResolvedValue(null),
    updateGeneratedImageUrl: jest.fn().mockResolvedValue(undefined),
    updateImageForSameFood: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock("../../services/foodLogService", () => ({
  __esModule: true,
  default: { addFoodEntry: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  getCachedImage: jest.fn().mockResolvedValue(null),
  generateFoodImage: jest.fn().mockResolvedValue(null),
}));
jest.mock("expo-file-system", () => ({
  __esModule: true,
  // Minimal fake of the SDK 57 object API: the screen checks size then reads the photo as base64.
  File: class {
    readonly uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join("");
    }
    get exists(): boolean {
      return false;
    }
    get size(): number {
      return 0;
    }
    async base64(): Promise<string> {
      return "";
    }
  },
}));
jest.mock("expo-linear-gradient", () => {
  const { View: RNView } = jest.requireActual("react-native");
  return { LinearGradient: RNView };
});
jest.mock("react-native-safe-area-context", () => {
  const { View: RNView } = jest.requireActual("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: RNView,
  };
});

const macros = { protein: 5, carbs: 20, fat: 2, fiber: 1, sugar: 3 };
const minerals = {
  calcium: 10,
  iron: 1,
  magnesium: 10,
  phosphorus: 50,
  potassium: 200,
  sodium: 35,
  zinc: 1,
  selenium: 1,
};
const vitamins = {
  vitaminA: 0,
  vitaminC: 0,
  vitaminD: 0,
  vitaminE: 0,
  vitaminK: 0,
  vitaminB1: 0,
  vitaminB2: 0,
  vitaminB3: 0,
  vitaminB6: 0,
  vitaminB12: 0,
  folate: 0,
};
const baseRenalDiet = {
  suitableForKidneyDisease: true,
  primaryConcerns: [],
  potassiumLevel: "low",
  phosphorusLevel: "moderate",
  sodiumLevel: "low",
  proteinLevel: "low",
  recommendation: "Fine in small portions.",
  warnings: [],
  modifications: "",
};

const navigation = { navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn(), canGoBack: () => true } as any;

function renderResults(params: Record<string, unknown>) {
  const route = { key: "r", name: "Results", params } as any;
  return render(<ResultsScreen navigation={navigation} route={route} />);
}

/** A history item: the analysis arrives fully formed, calories and confidence inside `nutritionData`. */
const historyParams = (renalDiet: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  source: "history",
  weight: 100,
  foodName: "Rice",
  historyId: "h1",
  nutritionData: { food: "Rice", calories: 120, macros, minerals, vitamins, renalDiet },
  ...extra,
});

const analysisResult = {
  food: "Rice",
  calories: 120,
  confidence: 0.9,
  macros,
  vitamins,
  minerals,
  renalDiet: { ...baseRenalDiet, overallSafetyFlag: "caution" },
};

describe("<ResultsScreen /> safety rendering", () => {
  beforeEach(() => jest.clearAllMocks());

  test("renalDiet without overallSafetyFlag renders 'Not assessed', never 'Safe', and does not call Gemini", async () => {
    const screen = await renderResults(historyParams(baseRenalDiet));
    expect(screen.getAllByText("Not assessed").length).toBeGreaterThan(0);
    expect(screen.queryByText("Safe")).toBeNull();
    expect(gemini.analyzeFood).not.toHaveBeenCalled();
    expect(gemini.analyzeFoodFromText).not.toHaveBeenCalled();
  });

  test("overallSafetyFlag 'caution' renders 'Use with caution'", async () => {
    const screen = await renderResults(historyParams({ ...baseRenalDiet, overallSafetyFlag: "caution" }));
    expect(screen.getAllByText("Use with caution").length).toBeGreaterThan(0);
  });

  test("no confidence in the data shows no confidence badge", async () => {
    const screen = await renderResults(historyParams(baseRenalDiet));
    expect(screen.queryByText(/\d+% confidence/i)).toBeNull();
    expect(screen.queryByText(/confidence/i)).toBeNull();
  });

  test("the medical disclaimer banner is present", async () => {
    const screen = await renderResults(historyParams(baseRenalDiet));
    expect(screen.getByText("Not medical advice")).toBeTruthy();
  });

  test("legacy history item with no renalDiet block still renders as unknown", async () => {
    const screen = await renderResults({ ...historyParams(baseRenalDiet), nutritionData: { food: "Rice" } });
    expect(screen.getAllByText("Not assessed").length).toBeGreaterThan(0);
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.getAllByText("Not available").length).toBeGreaterThan(0);
  });

  test("mineral rows format value and unit through i18n", async () => {
    const screen = await renderResults(historyParams(baseRenalDiet));
    expect(screen.getAllByText("35 mg").length).toBeGreaterThan(0);
    expect(screen.getAllByText("50 mg").length).toBeGreaterThan(0);
    expect(screen.getByText("120 kcal")).toBeTruthy();
    expect(screen.getAllByText("100 g").length).toBeGreaterThan(0);
  });
});

describe("<ResultsScreen /> add to log", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  test("two quick taps add the entry once, dated with the device-local day", async () => {
    const screen = await renderResults(historyParams(baseRenalDiet));
    const button = screen.getByTestId("results-add-to-log");
    screen.getByText("Add to Daily Log");

    await fireEvent.press(button);
    await fireEvent.press(button);

    await waitFor(() => expect(foodLogService.addFoodEntry).toHaveBeenCalledTimes(1));
    const entry = (foodLogService.addFoodEntry as jest.Mock).mock.calls[0][0];
    expect(entry.date).toBe(toLocalDateString());
    expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(entry.foodName).toBe("Rice");
    // Alert shows once; the button is disabled and relabelled so the same result cannot be logged twice.
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("results-add-to-log")).toBeDisabled();
    await screen.findByText("Added");
  });
});

describe("<ResultsScreen /> analysis flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  test("source 'text' analyses once with (searchText, weight, 'g') and saves history without a summary", async () => {
    (gemini.analyzeFoodFromText as jest.Mock).mockResolvedValueOnce(analysisResult);

    const screen = await renderResults({ source: "text", weight: 150, searchText: "rice" });

    await screen.findAllByText("Use with caution");
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(1);
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledWith("rice", 150, "g");
    expect(gemini.analyzeFood).not.toHaveBeenCalled();

    await waitFor(() => expect(searchHistoryService.saveSearch).toHaveBeenCalledTimes(1));
    const saved = (searchHistoryService.saveSearch as jest.Mock).mock.calls[0][0];
    expect("summary" in saved).toBe(false);
    expect(saved).toMatchObject({
      foodName: "Rice",
      calories: 120,
      confidence: 0.9,
      weight: 150,
      searchText: "rice",
      searchType: "text_search",
      nutritionData: { macros, vitamins, minerals, renalDiet: analysisResult.renalDiet },
    });
    expect(screen.getByText("90% confidence")).toBeTruthy();
  });

  test("links the generated hero image to the history item saved for this analysis", async () => {
    (gemini.analyzeFoodFromText as jest.Mock).mockResolvedValueOnce(analysisResult);
    (searchHistoryService.saveSearch as jest.Mock).mockResolvedValueOnce("hist-1");
    (generateFoodImage as jest.Mock).mockResolvedValueOnce("file:///x.png");

    const screen = await renderResults({ source: "text", weight: 100, searchText: "rice" });

    await waitFor(() =>
      expect(searchHistoryService.updateGeneratedImageUrl).toHaveBeenCalledWith("hist-1", "file:///x.png")
    );
    expect(searchHistoryService.updateGeneratedImageUrl).toHaveBeenCalledTimes(1);
    expect(searchHistoryService.saveSearch).toHaveBeenCalledTimes(1);
    expect((searchHistoryService.saveSearch as jest.Mock).mock.calls[0][0].foodName).toBe("Rice");
    expect(screen.getAllByText("Use with caution").length).toBeGreaterThan(0);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test("a history item without an image links its generated hero image by historyId, with no model call", async () => {
    (generateFoodImage as jest.Mock).mockResolvedValueOnce("file:///y.png");

    await renderResults(historyParams(baseRenalDiet, { historyId: "h-42" }));

    await waitFor(() =>
      expect(searchHistoryService.updateGeneratedImageUrl).toHaveBeenCalledWith("h-42", "file:///y.png")
    );
    expect(searchHistoryService.saveSearch).not.toHaveBeenCalled();
    expect(gemini.analyzeFoodFromText).not.toHaveBeenCalled();
    expect(gemini.analyzeFood).not.toHaveBeenCalled();
  });

  test("a failed analysis shows exactly one alert and offers retry", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {}); // logger.error is expected here
    (gemini.analyzeFoodFromText as jest.Mock).mockRejectedValueOnce(new Error("boom"));
    const screen = await renderResults({ source: "text", weight: 100, searchText: "rice" });

    await screen.findByText("Try again");
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(searchHistoryService.saveSearch).not.toHaveBeenCalled();
  });
});
