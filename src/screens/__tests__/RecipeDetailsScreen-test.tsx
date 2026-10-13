import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import { AiError } from "../../services/ai/errors";
import type { RecipeDetails } from "../../types/nutrition";
import type { ScreenProps } from "../../types/navigation";
import RecipeDetailsScreen, { SERVINGS_DEBOUNCE_MS, SERVINGS_MAX, recipeServingEstimate } from "../RecipeDetailsScreen";

const mockGetRecipeDetails = jest.fn();
let mockOnline = true;

jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));
jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { getRecipeDetails: (...args: unknown[]) => mockGetRecipeDetails(...args) },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function makeDetails(overrides: { minerals?: Record<string, unknown>; weight?: unknown; servings?: number } = {}) {
  return {
    name: "Lauki khichdi",
    description: "",
    servings: overrides.servings ?? 4,
    prepTime: "10 min",
    cookTime: "25 min",
    totalTime: "35 min",
    difficulty: "easy",
    cuisineType: "Gujarati",
    ingredients: [
      { name: "Rice", amount: "1 cup", notes: "Rinse twice before cooking." },
      { name: "Salt", amount: "½ tsp" },
    ],
    instructions: ["Rinse the rice.", "Cook for 3 whistles."],
    renalModifications: ["Lauki in place of potato."],
    nutritionPerServing: {
      food: "Lauki khichdi",
      calories: 250,
      macros: { protein: 6.2, carbs: 40, fat: 5, fiber: 2, sugar: 1 },
      vitamins: {},
      minerals: {
        calcium: 30,
        iron: 1,
        magnesium: 40,
        phosphorus: 112,
        potassium: 236,
        sodium: 148,
        zinc: 1,
        selenium: 2,
        ...overrides.minerals,
      },
      renalDiet: { overallSafetyFlag: "safe" },
      weight: "weight" in overrides ? overrides.weight : 250,
    },
    tips: ["Serve with thin buttermilk."],
    storage: "Keeps for one day in the fridge.",
    variations: [],
    kidneyFriendlyScore: 8,
  } as unknown as RecipeDetails;
}

function props(servings?: number) {
  const navigation = { navigate: jest.fn(), goBack: jest.fn() };
  const route = { key: "RecipeDetails", name: "RecipeDetails", params: { recipeName: "Lauki khichdi", servings } };
  return { navigation, all: { navigation, route } as unknown as ScreenProps<"RecipeDetails"> };
}

async function renderScreen(servings?: number) {
  const p = props(servings);
  const screen = await render(<RecipeDetailsScreen {...p.all} />);
  return { screen, navigation: p.navigation, all: p.all };
}

beforeEach(async () => {
  mockOnline = true;
  mockGetRecipeDetails.mockReset();
  await i18n.changeLanguage("en");
});

describe("recipeServingEstimate", () => {
  test("converts one serving to per 100 g, unrounded, and keeps missing values null", () => {
    const est = recipeServingEstimate(makeDetails({ minerals: { potassium: null, sodium: Number.NaN } }));
    expect(est?.grams).toBe(250);
    expect(est?.modelEstimate).toEqual({
      dishName: "Lauki khichdi",
      per100g: {
        kcal: 100,
        protein_g: (6.2 * 100) / 250,
        carbs_g: 16,
        fat_g: 2,
        potassium_mg: null,
        phosphorus_mg: (112 * 100) / 250,
        sodium_mg: null,
        calcium_mg: 12,
        magnesium_mg: 16,
      },
      ingredients: ["Rice", "Salt"],
      portionGrams: 250,
    });
  });

  test("no usable serving weight means nothing to check", () => {
    expect(recipeServingEstimate(makeDetails({ weight: undefined }))).toBeNull();
    expect(recipeServingEstimate(makeDetails({ weight: 0 }))).toBeNull();
    expect(recipeServingEstimate(makeDetails({ weight: -5 }))).toBeNull();
  });
});

describe("<RecipeDetailsScreen /> loading and loaded", () => {
  test("loading: the dish name from the route, a status line, skeletons, no footer", async () => {
    mockGetRecipeDetails.mockReturnValue(new Promise(() => {}));
    const { screen } = await renderScreen(4);
    expect(screen.getByText("Lauki khichdi")).toBeTruthy();
    expect(screen.getByText("Writing the recipe…")).toBeTruthy();
    expect(screen.queryByTestId("recipe-check-serving")).toBeNull();
    await waitFor(() => expect(mockGetRecipeDetails).toHaveBeenCalledWith("Lauki khichdi", 4));
  });

  test("loaded: estimate source, worked-out verdict, per-serving cards, ingredients, steps, changes, tips", async () => {
    mockGetRecipeDetails.mockResolvedValue(makeDetails());
    const { screen } = await renderScreen(4);
    expect(await screen.findByText("Gujarati · 35 min")).toBeTruthy();
    expect(screen.getByText("Serves 4")).toBeTruthy();
    expect(screen.getByText("AI estimate, not verified")).toBeTruthy();
    // K 236, P 112, Na 148 mg are all medium per serving (AKF / FDA bands), so the verdict is medium.
    expect(screen.getByTestId("recipe-verdict-medium")).toBeTruthy();
    expect(screen.getByText("Keep to one serving, and keep the rest of the day light.")).toBeTruthy();
    expect(screen.getByText("Worked out by NutriScan from the AI estimate")).toBeTruthy();
    expect(screen.getByText("In one serving")).toBeTruthy();
    expect(screen.getByText("One of 4 servings, about 250 g.")).toBeTruthy();
    expect(screen.getByLabelText("Potassium, about 236 mg, Medium")).toBeTruthy();
    expect(screen.getByLabelText("Phosphorus, about 112 mg, Medium")).toBeTruthy();
    expect(screen.getByLabelText("Sodium, about 148 mg, Medium")).toBeTruthy();
    expect(screen.getByLabelText("Protein, about 6.2 g")).toBeTruthy();
    expect(screen.getByText("For 4 servings")).toBeTruthy();
    expect(screen.getByLabelText("1 cup, Rice, Rinse twice before cooking.")).toBeTruthy();
    expect(screen.getByLabelText("Step 2. Cook for 3 whistles.")).toBeTruthy();
    expect(screen.getByText("Lauki in place of potato.")).toBeTruthy();
    expect(screen.getByText("Keeps for one day in the fridge.")).toBeTruthy();
    expect(screen.getByText("Recipe written by AI")).toBeTruthy();
    expect(screen.getByText("Information only. Follow your nephrologist’s advice.")).toBeTruthy();
  });

  test("a missing potassium is Not available and the verdict is unknown, never safe", async () => {
    mockGetRecipeDetails.mockResolvedValue(makeDetails({ minerals: { potassium: null, phosphorus: 40, sodium: 50 } }));
    const { screen } = await renderScreen(4);
    expect(await screen.findByTestId("recipe-verdict-unknown")).toBeTruthy();
    expect(screen.getByLabelText("Potassium. Not available")).toBeTruthy();
    expect(screen.getByText("Some numbers are missing, so this serving cannot be judged.")).toBeTruthy();
  });

  test("a high sodium is high even when potassium is missing", async () => {
    mockGetRecipeDetails.mockResolvedValue(makeDetails({ minerals: { potassium: null, sodium: 600 } }));
    const { screen } = await renderScreen(4);
    expect(await screen.findByTestId("recipe-verdict-high")).toBeTruthy();
  });
});

describe("<RecipeDetailsScreen /> Check a serving", () => {
  test("navigates to Results with one serving as an unverified per-100 g model estimate", async () => {
    mockGetRecipeDetails.mockResolvedValue(makeDetails());
    const { screen, navigation } = await renderScreen(4);
    await fireEvent.press(await screen.findByRole("button", { name: "Check a serving" }));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", {
      source: "recipe",
      foodId: null,
      grams: 250,
      weight: 250,
      foodName: "Lauki khichdi",
      modelEstimate: {
        dishName: "Lauki khichdi",
        per100g: {
          kcal: 100,
          protein_g: (6.2 * 100) / 250,
          carbs_g: 16,
          fat_g: 2,
          potassium_mg: (236 * 100) / 250,
          phosphorus_mg: (112 * 100) / 250,
          sodium_mg: (148 * 100) / 250,
          calcium_mg: 12,
          magnesium_mg: 16,
        },
        ingredients: ["Rice", "Salt"],
        portionGrams: 250,
      },
    });
  });

  test("without a serving weight the button is disabled and a notice says why", async () => {
    mockGetRecipeDetails.mockResolvedValue(makeDetails({ weight: undefined }));
    const { screen, navigation } = await renderScreen(4);
    const button = await screen.findByRole("button", { name: "Check a serving" });
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(
      screen.getByText("The AI did not give the weight of a serving, so a serving cannot be checked.")
    ).toBeTruthy();
    expect(screen.getByText("One of 4 servings; the weight of a serving is not available.")).toBeTruthy();
    await fireEvent.press(button);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});

describe("<RecipeDetailsScreen /> servings stepper", () => {
  afterEach(() => jest.useRealTimers());

  test("taps settle into one request for the final count; the bounds disable the buttons", async () => {
    jest.useFakeTimers();
    mockGetRecipeDetails.mockImplementation((_name: string, servings: number) =>
      Promise.resolve(makeDetails({ servings }))
    );
    const { screen } = await renderScreen(4);
    await act(async () => jest.advanceTimersByTime(0));
    expect(screen.getByText("For 4 servings")).toBeTruthy();
    expect(mockGetRecipeDetails).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole("button", { name: "More servings" }));
    await fireEvent.press(screen.getByRole("button", { name: "More servings" }));
    expect(screen.getByText("Serves 6")).toBeTruthy();
    expect(screen.getByText("Writing the recipe for 6 servings…")).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(SERVINGS_DEBOUNCE_MS - 1));
    expect(mockGetRecipeDetails).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(1));
    expect(mockGetRecipeDetails).toHaveBeenCalledTimes(2);
    expect(mockGetRecipeDetails).toHaveBeenLastCalledWith("Lauki khichdi", 6);
    expect(screen.getByText("For 6 servings")).toBeTruthy();
  });

  test("the stepper stops at 1 and at the maximum", async () => {
    mockGetRecipeDetails.mockResolvedValue(makeDetails({ servings: 1 }));
    const { screen } = await renderScreen(1);
    const fewer = await screen.findByRole("button", { name: "Fewer servings" });
    expect(fewer.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));

    const high = await renderScreen(99);
    expect(high.screen.getAllByText(`Serves ${SERVINGS_MAX}`).length).toBeGreaterThan(0);
    // Let its request answer before the test ends, so the update lands inside act.
    expect(await high.screen.findByTestId("recipe-check-serving")).toBeTruthy();
  });
});

describe("<RecipeDetailsScreen /> errors and offline", () => {
  test("error: the sentence, the reason, Try again asks again, Back leaves", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    mockGetRecipeDetails.mockRejectedValueOnce(new AiError("rate_limit", "429")).mockResolvedValueOnce(makeDetails());
    const { screen, navigation } = await renderScreen(4);
    expect(await screen.findByText("The recipe did not load this time.")).toBeTruthy();
    expect(screen.getByText("Too many requests right now. Wait a minute and try again.")).toBeTruthy();
    const error = within(screen.getByTestId("recipe-error"));
    await fireEvent.press(error.getByRole("button", { name: "Back" }));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(error.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Gujarati · 35 min")).toBeTruthy();
    expect(mockGetRecipeDetails).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });

  test("offline: no request, a way back, the stepper disabled; it loads by itself when back online", async () => {
    mockOnline = false;
    mockGetRecipeDetails.mockResolvedValue(makeDetails());
    const { screen, all } = await renderScreen(4);
    expect(
      screen.getByText("This recipe needs a connection to load. It opens by itself when you are back online.")
    ).toBeTruthy();
    expect(screen.getByText("Connect to the internet to use this.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "More servings" }).props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true })
    );
    expect(within(screen.getByTestId("recipe-offline")).getByRole("button", { name: "Back" })).toBeTruthy();
    expect(mockGetRecipeDetails).not.toHaveBeenCalled();

    mockOnline = true;
    await screen.rerender(<RecipeDetailsScreen {...all} />);
    expect(await screen.findByText("Gujarati · 35 min")).toBeTruthy();
    expect(mockGetRecipeDetails).toHaveBeenCalledTimes(1);
  });

  test("a network failure retries once when the connection comes back", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    mockGetRecipeDetails.mockRejectedValueOnce(new AiError("network", "offline")).mockResolvedValueOnce(makeDetails());
    const { screen, all } = await renderScreen(4);
    expect(await screen.findByText("No internet connection. Connect and try again.")).toBeTruthy();

    mockOnline = false;
    await screen.rerender(<RecipeDetailsScreen {...all} />);
    mockOnline = true;
    await screen.rerender(<RecipeDetailsScreen {...all} />);
    expect(await screen.findByText("Gujarati · 35 min")).toBeTruthy();
    expect(mockGetRecipeDetails).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});

describe("<RecipeDetailsScreen /> Gujarati", () => {
  test("headings, cards, stepper and the action read in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    mockGetRecipeDetails.mockResolvedValue(makeDetails());
    const { screen } = await renderScreen(4);
    expect(await screen.findByText("એક પીરસણમાં")).toBeTruthy();
    expect(screen.getByText("4 જણ માટે")).toBeTruthy();
    expect(screen.getByText("4 માંથી એક પીરસણ, આશરે 250 g.")).toBeTruthy();
    expect(screen.getByText("સામગ્રી")).toBeTruthy();
    expect(screen.getByText("રીત")).toBeTruthy();
    expect(screen.getByText("રેસીપી AI એ લખેલી")).toBeTruthy();
    expect(screen.getByRole("button", { name: "એક પીરસણ તપાસો" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "વધુ પીરસણ" })).toBeTruthy();
    expect(screen.getByLabelText(/^પોટેશિયમ, /)).toBeTruthy();
    // The screen is still mounted: switching back re-renders it, so let that settle inside act.
    await act(() => i18n.changeLanguage("en"));
  });
});
