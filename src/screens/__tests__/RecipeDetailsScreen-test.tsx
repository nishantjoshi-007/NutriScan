import React from "react";
import { render } from "@testing-library/react-native";
import "../../i18n/i18n";
import RecipeDetailsScreen from "../RecipeDetailsScreen";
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

jest.mock("../../services/foodLogService", () => ({ __esModule: true, default: {} }));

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
});
