import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import RecipeDetailsScreen from "../RecipeDetailsScreen";
import foodLogService from "../../services/foodLogService";
import geminiService from "../../services/geminiService";
import { toLocalDateString } from "../../utils/date";
import type { RecipeDetails } from "../../types/nutrition";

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

jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { getRecipeDetails: jest.fn(() => Promise.resolve(mockRecipe)) },
}));

jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  default: {
    getCachedImage: jest.fn(() => Promise.resolve(null)),
    generateRecipeImage: jest.fn(() => Promise.resolve(null)),
  },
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

describe("<RecipeDetailsScreen /> safety presentation", () => {
  test("renders the caution badge and an explicit unknown score instead of 8/10", async () => {
    const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) } as any;
    const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Test", servings: 2 } } as any;
    const screen = await render(<RecipeDetailsScreen navigation={navigation} route={route} />);

    await screen.findByText("Test Recipe");
    // Badge now renders for non-safe statuses too.
    await screen.findByText("Use with caution");
    // Missing score is shown as unknown, never defaulted.
    await screen.findByText("Score not available");
    expect(screen.queryByText("8/10")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
    // Disclaimer appears exactly once.
    expect(screen.getAllByText("Not medical advice")).toHaveLength(1);
  });

  test("shows the model's grams per serving and passes it to Results instead of 100 g", async () => {
    const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) } as any;
    const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Test", servings: 2 } } as any;
    const screen = await render(<RecipeDetailsScreen navigation={navigation} route={route} />);

    await screen.findByText("180 g per serving");

    await fireEvent.press(screen.getByTestId("recipe-analyze-nutrition"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", expect.objectContaining({ weight: 180 }));
  });

  test("adds one serving to today's local log with the model's weight and blocks double submit", async () => {
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    addFoodEntry.mockClear();
    // Keep the first save pending so the second tap lands while "saving".
    let finishSave: (value: unknown) => void = () => {};
    addFoodEntry.mockImplementationOnce(() => new Promise((resolve) => (finishSave = resolve)));
    const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) } as any;
    const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Test", servings: 2 } } as any;
    const screen = await render(<RecipeDetailsScreen navigation={navigation} route={route} />);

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
  });

  test("without a per-serving weight shows Not available and disables logging", async () => {
    const { weight: _omit, ...withoutWeight } = mockRecipe.nutritionPerServing as any;
    (geminiService.getRecipeDetails as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ...mockRecipe, nutritionPerServing: withoutWeight })
    );
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    addFoodEntry.mockClear();
    const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) } as any;
    const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Test", servings: 2 } } as any;
    const screen = await render(<RecipeDetailsScreen navigation={navigation} route={route} />);

    await screen.findByText("Test Recipe");
    expect(screen.getByTestId("recipe-serving-weight").props.children).toBe("Not available");
    expect(screen.queryByText("100 g per serving")).toBeNull();

    await fireEvent.press(screen.getByTestId("recipe-add-to-log"));
    await fireEvent.press(screen.getByTestId("recipe-analyze-nutrition"));
    expect(addFoodEntry).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});
