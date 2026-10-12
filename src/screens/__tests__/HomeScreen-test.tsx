import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import "../../i18n/i18n";
import HomeScreen from "../HomeScreen";
import searchHistoryService from "../../services/searchHistoryService";
import { findAnyCachedImage, generateFoodImage } from "../../services/imageGenerationService";
import type { SearchHistoryItem } from "../../types/searchHistory";

// Flipped per test; the mock factory below only reads it when `useIsOnline()` is called.
let mockOnline = true;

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

jest.mock("../../network/NetworkProvider", () => ({
  useIsOnline: () => mockOnline,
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

afterEach(() => {
  mockOnline = true;
});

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

describe("<HomeScreen /> loading and load failures", () => {
  beforeEach(() => jest.clearAllMocks());

  test("renders the dashboard immediately; stats show a spinner (not 0) while history loads", async () => {
    // A load that never settles keeps the screen in its loading state.
    (searchHistoryService.getSearchHistory as jest.Mock).mockReturnValueOnce(new Promise(() => {}));

    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    screen.getByText("Hello 👋");
    screen.getByText("Camera Scan");
    screen.getByText("Text Search");
    screen.getByText("Loading your history...");
    expect(screen.queryByText("0")).toBeNull();
    // One small spinner per stat card plus the inline loading state, each labelled.
    expect(screen.getAllByLabelText("Loading...").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText("View All")).toBeNull();
  });

  test("a rejected history load shows the error with retry; retry reloads and renders the items", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    (searchHistoryService.getSearchHistory as jest.Mock).mockRejectedValueOnce(new Error("storage down"));

    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    await screen.findByText("Couldn't load your scans.");
    const retry = screen.getByText("Try again");
    // Stats never fall back to 0 on a failure.
    expect(screen.getAllByText("Not available")).toHaveLength(3);
    expect(screen.queryByText("No scans yet")).toBeNull();
    expect(screen.queryByText("Mystery Curry")).toBeNull();
    expect(searchHistoryService.getSearchHistory).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();

    await fireEvent.press(retry);

    expect(searchHistoryService.getSearchHistory).toHaveBeenCalledTimes(2);
    await screen.findByText("Mystery Curry");
    expect(screen.queryByText("Couldn't load your scans.")).toBeNull();
    expect(screen.queryByText("Not available")).toBeNull();
    screen.getByText("View All");
    warn.mockRestore();
  });

  test("offline: image-less items use the cache only, never the image model", async () => {
    mockOnline = false;
    (searchHistoryService.getSearchHistory as jest.Mock).mockResolvedValueOnce(mockTextItems);

    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await screen.findByText("Dal");

    await waitFor(() => expect(findAnyCachedImage).toHaveBeenCalledTimes(2));
    expect(generateFoodImage).not.toHaveBeenCalled();
    expect(searchHistoryService.updateGeneratedImageUrl).not.toHaveBeenCalled();
    screen.getByTestId("offline-banner");
  });

  test("the meaningless '+N' badge next to 'This Week' is gone", async () => {
    (searchHistoryService.getSearchStats as jest.Mock).mockResolvedValueOnce({
      totalSearches: 12,
      thisWeek: 5,
      thisMonth: 9,
    });

    const navigation = { navigate: jest.fn() } as any;
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await screen.findByText("Mystery Curry");

    screen.getByText("12");
    screen.getByText("5");
    screen.getByText("9");
    expect(screen.queryByText(/^\+/)).toBeNull();
  });
});
