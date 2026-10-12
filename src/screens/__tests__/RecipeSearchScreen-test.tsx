import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import "../../i18n/i18n";
import type { ScreenProps } from "../../types/navigation";
import RecipeSearchScreen from "../RecipeSearchScreen";

const mockSearchRenalFriendlyRecipes = jest.fn();

jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { searchRenalFriendlyRecipes: (...args: unknown[]) => mockSearchRenalFriendlyRecipes(...args) },
}));
jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  generateFoodImage: jest.fn(() => Promise.resolve(null)),
  getCachedImage: jest.fn(() => Promise.resolve(null)),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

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

async function renderScreen() {
  const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) };
  const route = { key: "RecipeSearch", name: "RecipeSearch", params: undefined };
  const props = { navigation, route } as unknown as ScreenProps<"RecipeSearch">;
  return { navigation, screen: await render(<RecipeSearchScreen {...props} />) };
}

describe("<RecipeSearchScreen /> nutrient levels", () => {
  test("'moderate' renders as Moderate and an unrecognised level as Not assessed", async () => {
    mockSearchRenalFriendlyRecipes.mockResolvedValue([recipe]);
    const { screen } = await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    await fireEvent.press(screen.getByText("Search Recipes"));

    await waitFor(() => expect(mockSearchRenalFriendlyRecipes).toHaveBeenCalledWith("cabbage"));
    await screen.findByText("Cabbage sabzi");
    expect(screen.getByText("Moderate")).toBeTruthy();
    expect(screen.getByText("Low")).toBeTruthy();
    expect(screen.getByText("Not assessed")).toBeTruthy();
    expect(screen.queryByText("nonsense")).toBeNull();
  });

  test("renal friendliness 'excellent' renders its label and the quick chips send English queries", async () => {
    mockSearchRenalFriendlyRecipes.mockClear();
    mockSearchRenalFriendlyRecipes.mockResolvedValue([recipe]);
    const { screen } = await renderScreen();

    await fireEvent.press(screen.getByText("Gujarati dishes"));
    await waitFor(() => expect(mockSearchRenalFriendlyRecipes).toHaveBeenCalledWith("Gujarati dishes"));
    await screen.findByText("Cabbage sabzi");
    expect(screen.getByText("Excellent Choice")).toBeTruthy();
    expect(screen.getByTestId("friendliness-0").props.accessibilityLabel).toBe("Excellent Choice");
  });
});

describe("<RecipeSearchScreen /> favourites", () => {
  test("favourite button is labelled and searching again clears the favourite", async () => {
    mockSearchRenalFriendlyRecipes.mockClear();
    mockSearchRenalFriendlyRecipes.mockResolvedValue([recipe]);
    const { screen } = await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    await fireEvent.press(screen.getByText("Search Recipes"));
    await screen.findByText("Cabbage sabzi");

    expect(screen.getByTestId("favorite-0").props.accessibilityLabel).toBe("Save as favourite");
    await fireEvent.press(screen.getByTestId("favorite-0"));
    expect(screen.getByTestId("favorite-0").props.accessibilityLabel).toBe("Remove favourite");

    await fireEvent.press(screen.getByText("Search Recipes"));
    await waitFor(() => expect(mockSearchRenalFriendlyRecipes).toHaveBeenCalledTimes(2));
    await screen.findByText("Cabbage sabzi");
    expect(screen.getByTestId("favorite-0").props.accessibilityLabel).toBe("Save as favourite");
  });

  test("opening a recipe passes its name and servings to RecipeDetails", async () => {
    mockSearchRenalFriendlyRecipes.mockClear();
    mockSearchRenalFriendlyRecipes.mockResolvedValue([recipe]);
    const { screen, navigation } = await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    await fireEvent.press(screen.getByText("Search Recipes"));
    await screen.findByText("Cabbage sabzi");

    await fireEvent.press(screen.getByTestId("recipe-card-0"));
    expect(navigation.navigate).toHaveBeenCalledWith("RecipeDetails", {
      recipeName: "Cabbage sabzi",
      servings: 2,
      imageUrl: undefined,
    });
  });
});
