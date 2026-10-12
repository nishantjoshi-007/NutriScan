import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert } from "react-native";
import searchHistoryService from "../searchHistoryService";
import { SearchHistoryItem } from "../../types/searchHistory";

const SEARCH_HISTORY_KEY = "@NutriScan:SearchHistory";

function makeItem(foodName: string): Omit<SearchHistoryItem, "id" | "timestamp"> {
  return {
    foodName,
    weight: 100,
    calories: 50,
    confidence: 0.9,
    summary: {
      macros: { protein: 1, carbs: 2, fat: 3, fiber: 4, sugar: 5 },
      vitamins: [],
      minerals: [],
      warnings: [],
      tips: [],
    },
    nutritionData: null,
  } as unknown as Omit<SearchHistoryItem, "id" | "timestamp">;
}

describe("searchHistoryService", () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    jest.useRealTimers();
  });

  afterEach(() => {
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it("saveSearch then getSearchHistory returns items newest-first", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-11T10:00:00Z"));
    const firstId = await searchHistoryService.saveSearch(makeItem("Apple"));
    jest.setSystemTime(new Date("2026-10-11T10:05:00Z"));
    const secondId = await searchHistoryService.saveSearch(makeItem("Banana"));

    expect(firstId).toEqual(expect.any(String));
    expect(secondId).toEqual(expect.any(String));
    expect(firstId).not.toEqual(secondId);

    const history = await searchHistoryService.getSearchHistory();
    expect(history.map((item) => item.foodName)).toEqual(["Banana", "Apple"]);
    expect(history[0].id).toBe(secondId);
    expect(history[0].timestamp).toBeGreaterThan(history[1].timestamp);
  });

  it("saveSearch caps the history at 50 items", async () => {
    for (let i = 0; i < 55; i++) {
      await searchHistoryService.saveSearch(makeItem(`Food ${i}`));
    }
    const history = await searchHistoryService.getSearchHistory();
    expect(history).toHaveLength(50);
    expect(history.some((item) => item.foodName === "Food 54")).toBe(true);
  });

  it("deleteSearchItem removes only the given item", async () => {
    const keepId = await searchHistoryService.saveSearch(makeItem("Keep"));
    const dropId = await searchHistoryService.saveSearch(makeItem("Drop"));
    expect(keepId).not.toBeNull();
    expect(dropId).not.toBeNull();

    await searchHistoryService.deleteSearchItem(dropId as string);

    const history = await searchHistoryService.getSearchHistory();
    expect(history.map((item) => item.id)).toEqual([keepId]);
  });

  it("clearAllHistory empties the history", async () => {
    await searchHistoryService.saveSearch(makeItem("Apple"));
    await searchHistoryService.saveSearch(makeItem("Banana"));

    await searchHistoryService.clearAllHistory();

    expect(await searchHistoryService.getSearchHistory()).toEqual([]);
    expect(await AsyncStorage.getItem(SEARCH_HISTORY_KEY)).toBeNull();
  });

  it("saveSearch resolves null when storage fails, without alerting", async () => {
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.saveSearch(makeItem("Apple"))).resolves.toBeNull();
    expect(await searchHistoryService.getSearchHistory()).toEqual([]);
  });

  it("deleteSearchItem rejects when storage fails, without alerting", async () => {
    const id = await searchHistoryService.saveSearch(makeItem("Apple"));
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.deleteSearchItem(id as string)).rejects.toThrow("disk");
    // Nothing was written, so the item is still there.
    expect((await searchHistoryService.getSearchHistory()).map((item) => item.id)).toEqual([id]);
  });

  it("clearAllHistory rejects when storage fails, without alerting", async () => {
    jest.spyOn(AsyncStorage, "removeItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.clearAllHistory()).rejects.toThrow("disk");
  });

  it("getSearchHistory and getSearchStats reject when storage fails (never an empty history)", async () => {
    // Once per call: mockRestore() on the storage mock's own jest.fn would erase its implementation.
    jest
      .spyOn(AsyncStorage, "getItem")
      .mockRejectedValueOnce(new Error("disk"))
      .mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.getSearchHistory()).rejects.toThrow("disk");
    await expect(searchHistoryService.getSearchStats()).rejects.toThrow("disk");
  });

  it("a failed read does not let saveSearch overwrite the stored history", async () => {
    const id = await searchHistoryService.saveSearch(makeItem("Apple"));
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.saveSearch(makeItem("Banana"))).resolves.toBeNull();
    expect((await searchHistoryService.getSearchHistory()).map((item) => item.id)).toEqual([id]);
  });
});
