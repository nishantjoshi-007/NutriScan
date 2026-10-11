import React from "react";
import { render } from "@testing-library/react-native";
import "../../i18n/i18n";
import HomeScreen from "../HomeScreen";
import type { SearchHistoryItem } from "../../types/searchHistory";

// A stored scan whose nutritionData has no renalDiet block (older or malformed entry).
const mockItemWithoutRenalDiet = {
  id: "1",
  timestamp: Date.now(),
  imageUri: "file:///scan.jpg",
  weight: 100,
  foodName: "Mystery Curry",
  calories: 250,
  nutritionData: {
    macros: { protein: 1, carbs: 1, fat: 1, fiber: 1, sugar: 1 },
    vitamins: {},
    minerals: {},
    // renalDiet deliberately missing
  },
  summary: {
    macros: { protein: 1, carbs: 1, fat: 1, fiber: 1, sugar: 1 },
    vitamins: [],
    minerals: [],
    warnings: [],
    tips: [],
  },
} as unknown as SearchHistoryItem;

jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: {
    getSearchHistory: jest.fn(() => Promise.resolve([mockItemWithoutRenalDiet])),
    getSearchStats: jest.fn(() => Promise.resolve({ totalSearches: 1, thisWeek: 1, thisMonth: 1 })),
    updateGeneratedImageUrl: jest.fn(() => Promise.resolve()),
    updateImageForSameFood: jest.fn(() => Promise.resolve()),
    findGeneratedImageForFood: jest.fn(() => Promise.resolve(null)),
  },
}));

jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  default: {
    normalizeFoodName: (name: string) => name.toLowerCase(),
    findAnyCachedImage: jest.fn(() => Promise.resolve(null)),
    generateFoodImage: jest.fn(() => Promise.resolve(null)),
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (cb: () => void) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    ReactModule.useEffect(() => {
      cb();
    }, [cb]);
  },
  useNavigation: () => ({ navigate: jest.fn() }),
}));

describe("<HomeScreen /> safety labels", () => {
  test("a history item without renalDiet is shown as 'Not assessed', never 'Safe'", async () => {
    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} />);

    await screen.findByText("Mystery Curry");
    await screen.findByText("Not assessed");
    // The dot badge carries the same text as its accessibility label (never colour-only).
    expect(screen.getAllByLabelText("Not assessed").length).toBeGreaterThan(0);

    expect(screen.queryByText("Safe to eat")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
  });
});
