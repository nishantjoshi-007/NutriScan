import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import FoodLogScreen from "../FoodLogScreen";
import foodLogService from "../../services/foodLogService";
import { addDays, toLocalDateString } from "../../utils/date";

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
  default: { findAnyCachedImage: jest.fn().mockResolvedValue(null) },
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
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true }),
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

describe("<FoodLogScreen />", () => {
  test("renders the daily totals with the compact medical disclaimer", async () => {
    const screen = await render(<FoodLogScreen {...({} as any)} />);

    await screen.findByText("Not medical advice");
    expect(screen.getByText("Daily Summary")).toBeTruthy();
    expect(screen.getByText("Potassium")).toBeTruthy();
    expect(screen.queryByText("Not available")).toBeNull();
  });

  test("loads today's local day first and moves the selected day with the week strip", async () => {
    const getFoodLogForDate = foodLogService.getFoodLogForDate as jest.Mock;
    getFoodLogForDate.mockClear();
    const today = toLocalDateString();
    const screen = await render(<FoodLogScreen {...({} as any)} />);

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
});
