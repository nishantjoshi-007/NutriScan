import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import "../../i18n/i18n";
import type { ScreenProps } from "../../types/navigation";
import RecipeSearchScreen from "../RecipeSearchScreen";

const mockSearchRenalFriendlyRecipes = jest.fn();
let mockOnline = true;

jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));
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

describe("<RecipeSearchScreen /> errors and offline", () => {
  beforeEach(() => {
    mockOnline = true;
    mockSearchRenalFriendlyRecipes.mockReset();
  });

  test("a rejected search shows an inline error whose Try again repeats the same search", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    mockSearchRenalFriendlyRecipes.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([recipe]);
    const { screen } = await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    await fireEvent.press(screen.getByText("Search Recipes"));

    await screen.findByTestId("recipe-search-error");
    screen.getByText("Search failed");
    screen.getByText("Something went wrong. Try again.");
    expect(screen.queryByText("Discover Kidney-Friendly Recipes")).toBeNull();

    await fireEvent.press(screen.getByText("Try again"));
    await waitFor(() => expect(mockSearchRenalFriendlyRecipes).toHaveBeenCalledTimes(2));
    expect(mockSearchRenalFriendlyRecipes).toHaveBeenLastCalledWith("cabbage");
    await screen.findByText("Cabbage sabzi");
    expect(screen.queryByTestId("recipe-search-error")).toBeNull();
    consoleError.mockRestore();
  });

  test("offline disables the search button and quick chips and shows the notice; no model call", async () => {
    mockOnline = false;
    const { screen } = await renderScreen();

    screen.getByTestId("recipe-search-offline");
    screen.getByText("Connect to the internet to use this.");
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "cabbage");
    expect(screen.getByTestId("recipe-search-button").props.accessibilityState.disabled).toBe(true);
    const chip = screen.getByText("Gujarati dishes");
    await fireEvent.press(chip);
    expect(mockSearchRenalFriendlyRecipes).not.toHaveBeenCalled();
    // The keyboard's search key is blocked too.
    await fireEvent(screen.getByPlaceholderText(/search/i), "submitEditing");
    expect(mockSearchRenalFriendlyRecipes).not.toHaveBeenCalled();
  });

  test("an empty query shows the inline input error, makes no model call, and clears on typing", async () => {
    const { screen } = await renderScreen();

    await fireEvent(screen.getByPlaceholderText(/search/i), "submitEditing");
    screen.getByText("Please enter a search query");
    screen.getByRole("alert");
    expect(mockSearchRenalFriendlyRecipes).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), "c");
    expect(screen.queryByText("Please enter a search query")).toBeNull();
  });
});
