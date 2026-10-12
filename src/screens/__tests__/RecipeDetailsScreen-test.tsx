import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import RecipeDetailsScreen from "../RecipeDetailsScreen";
import foodLogService from "../../services/foodLogService";
import geminiService from "../../services/geminiService";
import { toLocalDateString } from "../../utils/date";
import type { RecipeDetails } from "../../types/nutrition";
import type { ScreenProps } from "../../types/navigation";

// Recipe whose per-serving assessment is "caution" and whose kidneyFriendlyScore was never returned.
const mockRecipe = {
  name: "Test Recipe",
  description: "A test recipe",
  servings: 2,
  prepTime: "5 min",
  cookTime: "10 min",
  totalTime: "15 min",
  difficulty: "easy",
  cuisineType: "Test",
  ingredients: [{ name: "Rice", amount: "1 cup" }],
  instructions: ["Cook it."],
  renalModifications: [],
  tips: [],
  storage: "",
  variations: [],
  kidneyFriendlyScore: undefined,
  nutritionPerServing: {
    weight: 180,
    calories: 200,
    macros: { protein: 4, carbs: 40, fat: 1, fiber: 1, sugar: 0 },
    vitamins: {},
    minerals: { potassium: 120, phosphorus: 80, sodium: 300 },
    renalDiet: {
      suitableForKidneyDisease: true,
      overallSafetyFlag: "caution",
      primaryConcerns: [],
      potassiumLevel: "low",
      phosphorusLevel: "moderate",
      sodiumLevel: "high",
      proteinLevel: "low",
      recommendation: "",
      warnings: [],
      modifications: "",
    },
  },
} as unknown as RecipeDetails;

let mockOnline = true;

jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));

jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { getRecipeDetails: jest.fn(() => Promise.resolve(mockRecipe)) },
}));

jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  getCachedImage: jest.fn(() => Promise.resolve(null)),
  generateRecipeImage: jest.fn(() => Promise.resolve(null)),
}));

jest.mock("../../services/foodLogService", () => ({
  __esModule: true,
  default: { addFoodEntry: jest.fn(() => Promise.resolve({})) },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-linear-gradient", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  return { LinearGradient: View };
});

async function renderScreen() {
  const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) };
  const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Test", servings: 2 } };
  const props = { navigation, route } as unknown as ScreenProps<"RecipeDetails">;
  return { navigation, screen: await render(<RecipeDetailsScreen {...props} />) };
}

describe("<RecipeDetailsScreen /> safety presentation", () => {
  test("renders the caution badge and an explicit unknown score instead of 8/10", async () => {
    const { screen } = await renderScreen();

    await screen.findByText("Test Recipe");
    // Badge now renders for non-safe statuses too.
    await screen.findByText("Use with caution");
    // Missing score is shown as unknown, never defaulted.
    await screen.findByText("Score not available");
    expect(screen.queryByText("8/10")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
    // Disclaimer appears exactly once.
    expect(screen.getAllByText("Not medical advice")).toHaveLength(1);
    // K / P / Na levels are shown with text, including the "high" sodium.
    expect(screen.getByText("High")).toBeTruthy();
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });

  test("shows the model's grams per serving and passes it to Results as a recipe source", async () => {
    const { screen, navigation } = await renderScreen();

    await screen.findByText("180 g per serving");

    await fireEvent.press(screen.getByTestId("recipe-analyze-nutrition"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Results",
      expect.objectContaining({
        source: "recipe",
        weight: 180,
        searchText: "Test Recipe",
        foodName: "Test Recipe",
        nutritionData: expect.objectContaining({ food: "Test Recipe", calories: 200 }),
      })
    );
    const params = navigation.navigate.mock.calls[0][1];
    expect(params).not.toHaveProperty("calories");
    expect(params).not.toHaveProperty("summary");
    expect(params).not.toHaveProperty("confidence");
  });

  test("adds one serving to today's local log with the model's weight and blocks double submit", async () => {
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    addFoodEntry.mockClear();
    // Keep the first save pending so the second tap lands while "saving".
    let finishSave: (value: unknown) => void = () => {};
    addFoodEntry.mockImplementationOnce(() => new Promise((resolve) => (finishSave = resolve)));
    const { screen } = await renderScreen();

    await screen.findByText("Test Recipe");
    const button = screen.getByTestId("recipe-add-to-log");
    await fireEvent.press(button);
    await fireEvent.press(button);
    await act(async () => {
      finishSave({});
    });

    expect(addFoodEntry).toHaveBeenCalledTimes(1);
    expect(addFoodEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        date: toLocalDateString(),
        foodName: "Test Recipe",
        weight: 180,
        calories: 200,
        potassium: 120,
        phosphorus: 80,
        sodium: 300,
      })
    );
    // The button confirms the save and does not allow a second entry.
    await screen.findByText("Added");
    await fireEvent.press(screen.getByTestId("recipe-add-to-log"));
    expect(addFoodEntry).toHaveBeenCalledTimes(1);
  });

  test("a failed save shows an inline notice, not an alert, and the next tap can retry", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    addFoodEntry.mockClear();
    addFoodEntry.mockRejectedValueOnce(new Error("disk"));
    const { screen } = await renderScreen();
    await screen.findByText("Test Recipe");

    await fireEvent.press(screen.getByTestId("recipe-add-to-log"));
    await screen.findByTestId("recipe-log-error");
    screen.getByText("Failed to add to food log");
    expect(screen.queryByText("Added")).toBeNull();

    await fireEvent.press(screen.getByTestId("recipe-add-to-log"));
    await screen.findByText("Added");
    expect(screen.queryByTestId("recipe-log-error")).toBeNull();
    expect(addFoodEntry).toHaveBeenCalledTimes(2);
  });

  test("without a per-serving weight shows Not available and disables logging", async () => {
    const { weight: _omit, ...withoutWeight } = mockRecipe.nutritionPerServing;
    (geminiService.getRecipeDetails as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ...mockRecipe, nutritionPerServing: withoutWeight })
    );
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    addFoodEntry.mockClear();
    const { screen, navigation } = await renderScreen();

    await screen.findByText("Test Recipe");
    expect(screen.getByTestId("recipe-serving-weight").props.children).toBe("Not available");
    expect(screen.queryByText("100 g per serving")).toBeNull();

    await fireEvent.press(screen.getByTestId("recipe-add-to-log"));
    await fireEvent.press(screen.getByTestId("recipe-analyze-nutrition"));
    expect(addFoodEntry).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  test("a failed fetch shows the error state with retry and back, under a header that also goes back", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    (geminiService.getRecipeDetails as jest.Mock).mockImplementationOnce(() => Promise.reject(new Error("boom")));
    const { screen, navigation } = await renderScreen();

    await screen.findByTestId("recipe-error");
    // Header chevron + ErrorState's own Back button: two ways out.
    const backControls = screen.getAllByLabelText("Back");
    expect(backControls).toHaveLength(2);
    screen.getByText("Recipe Details");
    await fireEvent.press(backControls[0]);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText("Back"));
    expect(navigation.goBack).toHaveBeenCalledTimes(2);

    await fireEvent.press(screen.getByText("Try again"));
    await screen.findByText("Test Recipe");
    consoleError.mockRestore();
  });

  test("the loading screen has a header with a back control", async () => {
    (geminiService.getRecipeDetails as jest.Mock).mockImplementationOnce(() => new Promise(() => {}));
    const { screen, navigation } = await renderScreen();

    screen.getByText("Loading recipe details...");
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });
});

describe("<RecipeDetailsScreen /> offline", () => {
  beforeEach(() => {
    mockOnline = true;
    (geminiService.getRecipeDetails as jest.Mock).mockClear();
  });

  test("offline on mount makes no model call and shows the network error; reconnecting fetches exactly once", async () => {
    mockOnline = false;
    const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) };
    const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Test", servings: 2 } };
    const props = { navigation, route } as unknown as ScreenProps<"RecipeDetails">;
    const screen = await render(<RecipeDetailsScreen {...props} />);

    await screen.findByTestId("recipe-error");
    screen.getByText("No internet connection. Connect and try again.");
    screen.getByText("Try again");
    expect(geminiService.getRecipeDetails).not.toHaveBeenCalled();

    mockOnline = true;
    await screen.rerender(<RecipeDetailsScreen {...props} />);

    await screen.findByText("Test Recipe");
    expect(geminiService.getRecipeDetails).toHaveBeenCalledTimes(1);
    expect(geminiService.getRecipeDetails).toHaveBeenCalledWith("Test", 2);
    expect(screen.queryByTestId("recipe-error")).toBeNull();
  });
});
