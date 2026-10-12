import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import "../../i18n/i18n";
import HomeScreen from "../HomeScreen";
import searchHistoryService from "../../services/searchHistoryService";
import { generateFoodImage } from "../../services/imageGenerationService";
import type { SearchHistoryItem } from "../../types/searchHistory";

// A stored scan whose nutritionData has no renalDiet block (older or malformed entry).
const mockItemWithoutRenalDiet = {
  id: "1",
  timestamp: Date.now(),
  imageUri: "file:///scan.jpg",
  weight: 100,
  foodName: "Mystery Curry",
  calories: 250,
  confidence: 0.8,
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

// Two text searches for the same food, neither with an image: one generation should serve both.
const mockTextItems = [
  { ...mockItemWithoutRenalDiet, id: "2", imageUri: "", searchText: "dal", foodName: "Dal" },
  { ...mockItemWithoutRenalDiet, id: "3", imageUri: "", searchText: "dal 200g", foodName: "Dal 200g" },
] as unknown as SearchHistoryItem[];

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
  findAnyCachedImage: jest.fn(() => Promise.resolve(null)),
  generateFoodImage: jest.fn(() => Promise.resolve(null)),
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
}));

const route = { key: "h", name: "Home", params: undefined } as any;

describe("<HomeScreen /> safety labels", () => {
  test("a history item without renalDiet is shown as 'Not assessed', never 'Safe'", async () => {
    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    await screen.findByText("Mystery Curry");
    await screen.findByText("Not assessed");
    // The badge carries the same text as its accessibility label (never colour-only).
    expect(screen.getAllByLabelText("Not assessed").length).toBeGreaterThan(0);

    expect(screen.queryByText("Safe to eat")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
  });

  test("no hardcoded name in the greeting", async () => {
    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await screen.findByText("Mystery Curry");
    expect(screen.queryByText(/Nishant/)).toBeNull();
  });
});

describe("<HomeScreen /> opening a history item", () => {
  test("navigates to Results with the stored analysis, not display fields", async () => {
    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    await fireEvent.press(await screen.findByText("Mystery Curry"));

    expect(navigation.navigate).toHaveBeenCalledTimes(1);
    const [routeName, params] = navigation.navigate.mock.calls[0];
    expect(routeName).toBe("Results");
    expect(params).toMatchObject({
      source: "history",
      historyId: "1",
      foodName: "Mystery Curry",
      weight: 100,
      imageUri: "file:///scan.jpg",
      nutritionData: { food: "Mystery Curry", calories: 250, confidence: 0.8, weight: 100 },
    });
    expect(params).not.toHaveProperty("calories");
    expect(params).not.toHaveProperty("confidence");
    expect(params).not.toHaveProperty("summary");
  });
});

describe("<HomeScreen /> history thumbnails", () => {
  beforeEach(() => jest.clearAllMocks());

  test("generates one image per food and persists it sequentially (same-food first, then the item)", async () => {
    (searchHistoryService.getSearchHistory as jest.Mock).mockResolvedValueOnce(mockTextItems);
    (generateFoodImage as jest.Mock).mockResolvedValueOnce("file:///dal.png");

    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await screen.findByText("Dal");

    await waitFor(() => expect(searchHistoryService.updateGeneratedImageUrl).toHaveBeenCalledTimes(2));
    expect(generateFoodImage).toHaveBeenCalledTimes(1);
    expect(searchHistoryService.updateGeneratedImageUrl).toHaveBeenNthCalledWith(1, "2", "file:///dal.png");
    expect(searchHistoryService.updateGeneratedImageUrl).toHaveBeenNthCalledWith(2, "3", "file:///dal.png");

    // For each item the same-food write completes before the item write starts.
    const sameFood = (searchHistoryService.updateImageForSameFood as jest.Mock).mock.invocationCallOrder;
    const perItem = (searchHistoryService.updateGeneratedImageUrl as jest.Mock).mock.invocationCallOrder;
    expect(sameFood[0]).toBeLessThan(perItem[0]);
    expect(perItem[0]).toBeLessThan(sameFood[1]);
    expect(sameFood[1]).toBeLessThan(perItem[1]);
  });
});
