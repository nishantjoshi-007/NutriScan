import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import FoodLogScreen from "../FoodLogScreen";
import foodLogService from "../../services/foodLogService";
import { addDays, toLocalDateString } from "../../utils/date";
import type { FoodLogEntry } from "../../types/foodLog";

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

describe("<FoodLogScreen />", () => {
  afterEach(() => changeLanguage("en"));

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
});
