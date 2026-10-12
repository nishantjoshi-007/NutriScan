import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import "../../i18n/i18n";
import ResultsScreen from "../ResultsScreen";
import gemini from "../../services/geminiService";
import searchHistoryService from "../../services/searchHistoryService";
import foodLogService from "../../services/foodLogService";
import { generateFoodImage } from "../../services/imageGenerationService";
import { toLocalDateString } from "../../utils/date";
import { AiError } from "../../services/ai/errors";

// Flipped per test; `rerender` after a flip simulates the device reconnecting.
let mockOnline = true;
jest.mock("../../network/NetworkProvider", () => ({
  __esModule: true,
  useIsOnline: () => mockOnline,
}));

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

function resultsElement(params: Record<string, unknown>) {
  const route = { key: "r", name: "Results", params } as any;
  return <ResultsScreen navigation={navigation} route={route} />;
}

function renderResults(params: Record<string, unknown>) {
  return render(resultsElement(params));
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
    mockOnline = true;
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  test("two quick taps add the entry once, dated with the device-local day, with no alert", async () => {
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
    // The button is disabled and relabelled: that is the confirmation, no alert.
    await screen.findByText("Added");
    expect(screen.getByTestId("results-add-to-log")).toBeDisabled();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(screen.queryByTestId("results-log-error")).toBeNull();
  });

  test("a storage failure shows an inline notice instead of an alert and keeps the button usable", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {}); // logger.error is expected here
    (foodLogService.addFoodEntry as jest.Mock).mockRejectedValueOnce(new Error("disk full"));
    const screen = await renderResults(historyParams(baseRenalDiet));

    await fireEvent.press(screen.getByTestId("results-add-to-log"));

    const notice = await screen.findByTestId("results-log-error");
    expect(within(notice).getByText("Failed to add food entry")).toBeTruthy();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(screen.getByText("Add to Daily Log")).toBeTruthy();

    // The next tap clears the notice and succeeds.
    await fireEvent.press(screen.getByTestId("results-add-to-log"));
    await screen.findByText("Added");
    expect(screen.queryByTestId("results-log-error")).toBeNull();
    expect(foodLogService.addFoodEntry).toHaveBeenCalledTimes(2);
  });

  test("a legacy item without nutrient values is never logged; the reason shows inline", async () => {
    const screen = await renderResults({ ...historyParams(baseRenalDiet), nutritionData: { food: "Rice" } });

    await fireEvent.press(screen.getByTestId("results-add-to-log"));

    const notice = await screen.findByTestId("results-log-error");
    expect(within(notice).getByText("This item has no nutrient values to log. Analyse it again first.")).toBeTruthy();
    expect(foodLogService.addFoodEntry).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});

describe("<ResultsScreen /> analysis flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOnline = true;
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
    // The default mock resolves null (history write failed): the result stays, with a warning.
    await screen.findByTestId("results-history-warning");
    expect(screen.getByText("This analysis could not be saved to your history.")).toBeTruthy();
  });

  test("a history item that saved shows no history warning", async () => {
    (gemini.analyzeFoodFromText as jest.Mock).mockResolvedValueOnce(analysisResult);
    (searchHistoryService.saveSearch as jest.Mock).mockResolvedValueOnce("hist-9");

    const screen = await renderResults({ source: "text", weight: 100, searchText: "rice" });

    await screen.findAllByText("Use with caution");
    await waitFor(() => expect(searchHistoryService.saveSearch).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("results-history-warning")).toBeNull();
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

  test("a failed analysis shows the error state with no alert; Try again re-runs it, Back goes back", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {}); // logger.error is expected here
    (gemini.analyzeFoodFromText as jest.Mock)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(analysisResult);
    const screen = await renderResults({ source: "text", weight: 100, searchText: "rice" });

    await screen.findByText("Try again");
    expect(screen.getByText("Analysis Failed")).toBeTruthy();
    expect(screen.getByText("Something went wrong. Try again.")).toBeTruthy();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(searchHistoryService.saveSearch).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Back"));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText("Try again"));
    await screen.findAllByText("Use with caution");
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(2);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test("an unreadable photo shows the image-processing title, not an AI error", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const screen = await renderResults({ source: "camera", weight: 100, imageUri: undefined });

    await screen.findByText("Try again");
    expect(screen.getByText("Image Processing Error")).toBeTruthy();
    expect(gemini.analyzeFood).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});

describe("<ResultsScreen /> offline", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });
  afterEach(() => {
    mockOnline = true;
  });

  test("offline at mount never calls the model and shows the network error", async () => {
    mockOnline = false;
    const screen = await renderResults({ source: "text", weight: 100, searchText: "rice" });

    expect(screen.getByText("Analysis Failed")).toBeTruthy();
    expect(screen.getByText("No internet connection. Connect and try again.")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
    expect(gemini.analyzeFoodFromText).not.toHaveBeenCalled();
    expect(gemini.analyzeFood).not.toHaveBeenCalled();
    expect(screen.queryByText("Analyzing your food...")).toBeNull();
  });

  test("coming back online retries exactly once", async () => {
    mockOnline = false;
    (gemini.analyzeFoodFromText as jest.Mock).mockResolvedValueOnce(analysisResult);
    const params = { source: "text", weight: 100, searchText: "rice" };
    const screen = await renderResults(params);
    expect(gemini.analyzeFoodFromText).not.toHaveBeenCalled();

    mockOnline = true;
    await screen.rerender(resultsElement(params));

    await screen.findAllByText("Use with caution");
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(1);
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledWith("rice", 100, "g");

    // A further re-render with the same connection state must not analyse again.
    await screen.rerender(resultsElement(params));
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(1);
  });

  test("a network failure while online retries by itself only after an offline → online transition", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    (gemini.analyzeFoodFromText as jest.Mock)
      .mockRejectedValueOnce(new AiError("network", "offline"))
      .mockResolvedValueOnce(analysisResult);
    const params = { source: "text", weight: 100, searchText: "rice" };
    const screen = await renderResults(params);

    await screen.findByText("No internet connection. Connect and try again.");
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(1);

    mockOnline = false;
    await screen.rerender(resultsElement(params));
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(1);

    mockOnline = true;
    await screen.rerender(resultsElement(params));
    await screen.findAllByText("Use with caution");
    expect(gemini.analyzeFoodFromText).toHaveBeenCalledTimes(2);
  });
});
