import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import "../../i18n/i18n";

const mockSearchRenalFriendlyRecipes = jest.fn();

jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { searchRenalFriendlyRecipes: (...args: unknown[]) => mockSearchRenalFriendlyRecipes(...args) },
}));
jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  default: { generateFoodImage: jest.fn().mockResolvedValue(null), getCachedImage: jest.fn().mockResolvedValue(null) },
  generateFoodImage: jest.fn().mockResolvedValue(null),
  getCachedImage: jest.fn().mockResolvedValue(null),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true }),
  useFocusEffect: () => {},
}));
jest.mock("expo-linear-gradient", () => {
  const { View } = require("react-native");
  return { LinearGradient: ({ children }: { children: React.ReactNode }) => <View>{children}</View> };
});

import RecipeSearchScreen from "../RecipeSearchScreen";

const recipe = {
  name: "Cabbage sabzi",
  description: "Low potassium",
  cookingTime: "20",
  difficulty: "easy",
  servings: 2,
  cuisineType: "Gujarati",
  renalFriendliness: "excellent",
  keyBenefits: [],
  mainIngredients: [],
  estimatedNutrition: { calories: 120, potassium: "moderate", phosphorus: "low", sodium: "nonsense" },
};

describe("<RecipeSearchScreen /> nutrient levels", () => {
  test("'moderate' renders as Moderate and an unrecognised level as Not assessed", async () => {
    mockSearchRenalFriendlyRecipes.mockResolvedValue([recipe]);
    const screen = await render(<RecipeSearchScreen />);
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    await fireEvent.press(screen.getByText("Search Recipes"));

    await waitFor(() => expect(mockSearchRenalFriendlyRecipes).toHaveBeenCalledWith("cabbage"));
    await screen.findByText("Cabbage sabzi");
    expect(screen.getByText("Moderate")).toBeTruthy();
    expect(screen.getByText("Low")).toBeTruthy();
    expect(screen.getByText("Not assessed")).toBeTruthy();
    expect(screen.queryByText("nonsense")).toBeNull();
  });
});

describe("<RecipeSearchScreen /> favourites", () => {
  test("favouriting a recipe then searching again clears the favourite", async () => {
    mockSearchRenalFriendlyRecipes.mockClear();
    mockSearchRenalFriendlyRecipes.mockResolvedValue([recipe]);
    const screen = await render(<RecipeSearchScreen />);
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    await fireEvent.press(screen.getByText("Search Recipes"));
    await screen.findByText("Cabbage sabzi");

    await fireEvent.press(screen.getByTestId("favorite-0"));
    expect(screen.getByTestId("favorite-0").props.accessibilityState).toEqual({ selected: true });

    await fireEvent.press(screen.getByText("Search Recipes"));
    await waitFor(() => expect(mockSearchRenalFriendlyRecipes).toHaveBeenCalledTimes(2));
    await screen.findByText("Cabbage sabzi");
    expect(screen.getByTestId("favorite-0").props.accessibilityState).toEqual({ selected: false });
  });
});
