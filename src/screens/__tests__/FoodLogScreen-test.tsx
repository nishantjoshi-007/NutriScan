import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import FoodLogScreen from "../FoodLogScreen";
import foodLogService from "../../services/foodLogService";
import geminiService from "../../services/geminiService";
import { AiError } from "../../services/ai/errors";
import { addDays, toLocalDateString } from "../../utils/date";
import { logger } from "../../utils/logger";
import type { FoodLogEntry } from "../../types/foodLog";
import type { NutritionData } from "../../types/nutrition";

jest.mock("../../services/foodLogService", () => ({
  __esModule: true,
  default: {
    getFoodLogForDate: jest.fn().mockImplementation((date: string) =>
      Promise.resolve({
        date,
        entries: [],
        totalNutrients: { weight: 0, calories: 0, potassium: 0, phosphorus: 0, sodium: 0 },
      })
    ),
    getFullNutritionData: jest.fn().mockResolvedValue(null),
    addFoodEntry: jest
      .fn()
      .mockImplementation((entry: object) => Promise.resolve({ ...entry, id: "new", timestamp: Date.now() })),
  },
}));
jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { analyzeFoodFromText: jest.fn() },
}));
jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: { findGeneratedImageForFood: jest.fn().mockResolvedValue(null) },
}));
jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  findAnyCachedImage: jest.fn().mockResolvedValue(null),
}));
jest.mock("react-native-safe-area-context", () => {
  const { View: RNView } = jest.requireActual("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: RNView,
  };
});
jest.mock("@react-navigation/native", () => {
  const ReactActual = jest.requireActual("react");
  return {
    // Like the real hook, re-runs when the callback identity changes (selected date).
    useFocusEffect: (cb: () => void) =>
      ReactActual.useEffect(() => {
        cb();
      }, [cb]),
  };
});
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
}));

const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true } as any;
const route = { key: "FoodLog", name: "FoodLog", params: undefined } as any;
const renderScreen = () => render(<FoodLogScreen navigation={navigation} route={route} />);

const changeLanguage = (lng: string) =>
  act(async () => {
    await i18n.changeLanguage(lng);
  });

/** An entry written by the old "fromHistory" path: nutrients only, no stored renal assessment. */
const entryWithoutRenalDiet = (date: string): FoodLogEntry => ({
  id: "e1",
  date,
  foodName: "Boiled rice",
  weight: 150,
  calories: 190,
  potassium: 40,
  phosphorus: 50,
  sodium: 2,
  timestamp: new Date(`${date}T08:30:00`).getTime(),
});

/** A minimal but complete analysis for the add-food path. */
const analysis = (food: string, weight: number): NutritionData => ({
  food,
  weight,
  calories: 130,
  macros: { protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0 },
  vitamins: {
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
  },
  minerals: { calcium: 10, iron: 0.2, magnesium: 12, phosphorus: 43, potassium: 35, sodium: 1, zinc: 0.5, selenium: 7 },
  renalDiet: {
    suitableForKidneyDisease: true,
    overallSafetyFlag: "safe",
    primaryConcerns: [],
    potassiumLevel: "low",
    phosphorusLevel: "low",
    sodiumLevel: "low",
    proteinLevel: "low",
    recommendation: "Fine in a normal portion.",
    warnings: [],
    modifications: "",
  },
});

/** Opens the add-food sheet, types a description and submits. */
const submitFood = async (screen: Awaited<ReturnType<typeof renderScreen>>, description: string) => {
  await fireEvent.press(screen.getByTestId("food-log-add"));
  await screen.findByTestId("add-food-description");
  await fireEvent.changeText(screen.getByTestId("add-food-description"), description);
  await fireEvent.press(screen.getByTestId("add-food-submit"));
};

describe("<FoodLogScreen />", () => {
  // Failure paths log through logger.error on purpose; keep the test output quiet.
  beforeEach(() => {
    jest.spyOn(logger, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    return changeLanguage("en");
  });

  test("renders the daily totals with the compact medical disclaimer", async () => {
    const screen = await renderScreen();

    await screen.findByText("Not medical advice");
    expect(screen.getByText("Daily Summary")).toBeTruthy();
    expect(screen.getByText("Potassium")).toBeTruthy();
    // Calories label is a pending key (merged by the coordinator), so assert the bar itself.
    expect(screen.getByTestId("food-log-summary-calories")).toBeTruthy();
    expect(screen.getAllByRole("progressbar")).toHaveLength(4);
    expect(screen.queryByText("Not available")).toBeNull();
  });

  test("summary bars render in Gujarati too (labels are keys, not compared English text)", async () => {
    await changeLanguage("gu");
    const screen = await renderScreen();

    await screen.findByText(i18n.t("foodLog.dailySummary"));
    expect(screen.getAllByRole("progressbar")).toHaveLength(4);
    expect(screen.getByText(i18n.t("results.potassium"))).toBeTruthy();
    expect(screen.queryByText("Potassium")).toBeNull();
    expect(screen.queryByText("Daily Summary")).toBeNull();
  });

  test("day strip shows seven cells with locale weekday letters, not a hardcoded English array", async () => {
    const today = toLocalDateString();
    const screen = await renderScreen();
    await screen.findByText("Daily Summary");

    const cells = screen.getAllByTestId(/^food-log-day-\d{4}-\d{2}-\d{2}$/);
    expect(cells).toHaveLength(7);
    expect(screen.getByTestId(`food-log-day-${today}`)).toBeTruthy();

    await changeLanguage("gu");
    await screen.rerender(<FoodLogScreen navigation={navigation} route={route} />);
    await screen.findByText(i18n.t("foodLog.dailySummary"));
    const letters = screen
      .getAllByTestId(/^food-log-day-\d{4}-\d{2}-\d{2}$/)
      .map((cell) => cell.props.accessibilityLabel as string);
    expect(letters).toHaveLength(7);
    // Gujarati script, no Latin weekday names.
    expect(letters.every((label) => /[઀-૿]/.test(label) && !/Monday|Sunday/.test(label))).toBe(true);
  });

  test("loads today's local day first and moves the selected day with the week strip", async () => {
    const getFoodLogForDate = foodLogService.getFoodLogForDate as jest.Mock;
    getFoodLogForDate.mockClear();
    const today = toLocalDateString();
    const screen = await renderScreen();

    await screen.findByText("Daily Summary");
    expect(getFoodLogForDate).toHaveBeenCalledWith(today);
    expect(screen.getByTestId(`food-log-day-${today}`).props.accessibilityState).toEqual({ selected: true });

    await fireEvent.press(screen.getByTestId("food-log-next-week"));
    await screen.findByText("Daily Summary");
    const nextWeek = addDays(today, 7);
    expect(getFoodLogForDate).toHaveBeenLastCalledWith(nextWeek);
    expect(screen.getByTestId(`food-log-day-${nextWeek}`).props.accessibilityState).toEqual({ selected: true });

    await fireEvent.press(screen.getByTestId("food-log-prev-week"));
    await screen.findByText("Daily Summary");
    expect(getFoodLogForDate).toHaveBeenLastCalledWith(today);
  });

  test("an entry without a stored renal assessment shows 'Not assessed', never a threshold-based SAFE tag", async () => {
    const getFoodLogForDate = foodLogService.getFoodLogForDate as jest.Mock;
    const today = toLocalDateString();
    const entry = entryWithoutRenalDiet(today);
    getFoodLogForDate.mockResolvedValueOnce({
      date: today,
      entries: [entry],
      totalNutrients: { weight: 150, calories: 190, potassium: 40, phosphorus: 50, sodium: 2 },
    });
    const screen = await renderScreen();

    await screen.findByText("Boiled rice");
    // Low K and P would have passed the old local thresholds (K<200 && P<150, P<100).
    expect(screen.queryByText("SAFE")).toBeNull();
    expect(screen.queryByText("LOW PHOS")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.getByTestId("food-log-entry-safety-e1").props.accessibilityLabel).toBe("Not assessed");
    expect(screen.getByLabelText("Delete")).toBeTruthy();
    expect(screen.getByText("150 g")).toBeTruthy();
    // Row value and the Breakfast section total both read 190 kcal.
    expect(screen.getAllByText("190 kcal")).toHaveLength(2);
    expect(screen.getByText("Breakfast")).toBeTruthy();
  });

  test("whole-day empty shows one empty state and no per-meal cards", async () => {
    const screen = await renderScreen();
    await screen.findByTestId("food-log-empty");
    expect(screen.queryByText("Breakfast")).toBeNull();
    expect(screen.getByText("Add Your First Food")).toBeTruthy();
  });

  test("a failed read shows an error with retry and never an empty day with zero totals", async () => {
    const getFoodLogForDate = foodLogService.getFoodLogForDate as jest.Mock;
    getFoodLogForDate.mockClear();
    getFoodLogForDate.mockRejectedValueOnce(new Error("storage unavailable"));
    const screen = await renderScreen();

    await screen.findByText("Couldn't load the food log for this day.");
    expect(screen.queryByText("Daily Summary")).toBeNull();
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
    expect(screen.queryByTestId("food-log-empty")).toBeNull();
    // Header and week strip stay usable.
    expect(screen.getByTestId("food-log-next-week")).toBeTruthy();
    expect(getFoodLogForDate).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText("Try again"));
    await screen.findByText("Daily Summary");
    expect(getFoodLogForDate).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Couldn't load the food log for this day.")).toBeNull();
    expect(screen.getAllByRole("progressbar")).toHaveLength(4);
  });

  test("switching day keeps the summary mounted and dimmed with a small spinner, no full-screen loader", async () => {
    const getFoodLogForDate = foodLogService.getFoodLogForDate as jest.Mock;
    const today = toLocalDateString();
    const screen = await renderScreen();
    await screen.findByText("Daily Summary");
    expect(screen.queryByLabelText("Loading...")).toBeNull();

    let resolveNext: (log: unknown) => void = () => {};
    getFoodLogForDate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveNext = resolve;
        })
    );
    await fireEvent.press(screen.getByTestId(`food-log-day-${addDays(today, 1)}`));

    // Still showing the previous day's content, just not interactive, while the next day loads.
    expect(screen.getByTestId("food-log-summary-potassium")).toBeTruthy();
    expect(screen.queryByTestId("food-log-loading")).toBeNull();
    expect(screen.queryByText("Loading food logs...")).toBeNull();
    expect(screen.getByTestId("food-log-content").props.pointerEvents).toBe("none");
    expect(screen.getByLabelText("Loading...")).toBeTruthy();

    await act(async () => {
      resolveNext({
        date: addDays(today, 1),
        entries: [],
        totalNutrients: { weight: 0, calories: 0, potassium: 0, phosphorus: 0, sodium: 0 },
      });
    });
    expect(screen.getByTestId("food-log-content").props.pointerEvents).toBe("auto");
    expect(screen.queryByLabelText("Loading...")).toBeNull();
  });

  test("an AI failure on add shows inside the still-open sheet, not as an alert", async () => {
    const analyzeFoodFromText = geminiService.analyzeFoodFromText as jest.Mock;
    analyzeFoodFromText.mockRejectedValueOnce(new AiError("rate_limit", "429"));
    const screen = await renderScreen();
    await screen.findByText("Daily Summary");

    await submitFood(screen, "Boiled rice");

    const notice = await screen.findByTestId("add-food-error");
    expect(notice).toBeTruthy();
    expect(screen.getByText(i18n.t("ai.errors.rate_limit"))).toBeTruthy();
    // Sheet stays open with the description intact so the user can retry or edit.
    expect(screen.getByTestId("add-food-description").props.value).toBe("Boiled rice");
    expect(screen.queryByTestId("food-log-added")).toBeNull();

    // Closing clears the error; reopening starts clean.
    await fireEvent.press(screen.getByTestId("add-food-close"));
    await fireEvent.press(screen.getByTestId("food-log-add"));
    await screen.findByTestId("add-food-description");
    expect(screen.queryByTestId("add-food-error")).toBeNull();
  });

  test("a successful add closes the sheet, reloads the day and confirms inline", async () => {
    const analyzeFoodFromText = geminiService.analyzeFoodFromText as jest.Mock;
    const getFoodLogForDate = foodLogService.getFoodLogForDate as jest.Mock;
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    analyzeFoodFromText.mockResolvedValueOnce(analysis("Boiled rice", 150));
    getFoodLogForDate.mockClear();
    const screen = await renderScreen();
    await screen.findByText("Daily Summary");

    await submitFood(screen, "rice, boiled");

    await screen.findByText("Boiled rice added to your log!");
    expect(screen.getByTestId("food-log-added")).toBeTruthy();
    expect(screen.queryByTestId("add-food-description")).toBeNull();
    expect(screen.queryByTestId("add-food-error")).toBeNull();
    expect(addFoodEntry).toHaveBeenCalledWith(
      expect.objectContaining({ foodName: "Boiled rice", weight: 150, potassium: 35, phosphorus: 43, sodium: 1 })
    );
    expect(getFoodLogForDate).toHaveBeenCalledTimes(2);

    // The confirmation goes away on the next date change.
    await fireEvent.press(screen.getByTestId("food-log-next-week"));
    await screen.findByText("Daily Summary");
    expect(screen.queryByTestId("food-log-added")).toBeNull();
  });

  test("a model weight that is not a positive number is rejected inside the sheet, never logged", async () => {
    const analyzeFoodFromText = geminiService.analyzeFoodFromText as jest.Mock;
    const addFoodEntry = foodLogService.addFoodEntry as jest.Mock;
    addFoodEntry.mockClear();
    analyzeFoodFromText.mockResolvedValueOnce(analysis("Boiled rice", 0));
    const screen = await renderScreen();
    await screen.findByText("Daily Summary");

    await submitFood(screen, "Boiled rice");

    await screen.findByTestId("add-food-error");
    expect(screen.getByText(i18n.t("ai.errors.invalid_response"))).toBeTruthy();
    expect(addFoodEntry).not.toHaveBeenCalled();
    expect(screen.getByTestId("add-food-description")).toBeTruthy();
  });
});
