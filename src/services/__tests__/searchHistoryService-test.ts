import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert } from "react-native";
import searchHistoryService, { MAX_HISTORY_ITEMS } from "../searchHistoryService";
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
    // "Search saved to history" is a dev-only debug line, written once per save.
    jest.spyOn(console, "log").mockImplementation(() => {});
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

  it("saveSearch caps the history at 500 items, pruning the oldest (D-057)", async () => {
    const stored = Array.from({ length: MAX_HISTORY_ITEMS }, (_, i) => ({
      ...makeItem(`Food ${i}`),
      id: `id-${i}`,
      timestamp: 1_000 + i,
    }));
    await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ schemaVersion: 3, items: stored }));

    expect(MAX_HISTORY_ITEMS).toBe(500);
    await searchHistoryService.saveSearch(makeItem("Newest"));
    const history = await searchHistoryService.getSearchHistory();
    expect(history).toHaveLength(500);
    expect(history[0].foodName).toBe("Newest");
    expect(history.some((item) => item.id === "id-0")).toBe(false);
    expect(history.some((item) => item.id === "id-1")).toBe(true);
  });

  it("keeps more than the old cap of 50", async () => {
    for (let i = 0; i < 55; i++) {
      await searchHistoryService.saveSearch(makeItem(`Food ${i}`));
    }
    expect(await searchHistoryService.getSearchHistory()).toHaveLength(55);
  });

  describe("removeItem and restoreItem (History, Undo)", () => {
    async function seed() {
      const items = ["Apple", "Banana", "Cherry"].map((name, i) => ({
        ...makeItem(name),
        id: name.toLowerCase(),
        timestamp: 100 + i,
      }));
      await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ schemaVersion: 3, items }));
    }

    it("removeItem takes one item out and returns it", async () => {
      await seed();
      const removed = await searchHistoryService.removeItem("banana");
      expect(removed).toMatchObject({ id: "banana", foodName: "Banana", timestamp: 101 });
      const ids = (await searchHistoryService.getSearchHistory()).map((item) => item.id);
      expect(ids).toEqual(["cherry", "apple"]);
    });

    it("removeItem returns null and writes nothing for an unknown id", async () => {
      await seed();
      const setItem = jest.spyOn(AsyncStorage, "setItem");
      setItem.mockClear();
      expect(await searchHistoryService.removeItem("nope")).toBeNull();
      expect(setItem).not.toHaveBeenCalled();
      expect(await searchHistoryService.getSearchHistory()).toHaveLength(3);
    });

    it("restoreItem puts the item back in its original place, with its id and timestamp", async () => {
      await seed();
      const removed = await searchHistoryService.removeItem("banana");
      await searchHistoryService.restoreItem(removed as SearchHistoryItem);
      const history = await searchHistoryService.getSearchHistory();
      expect(history.map((item) => item.id)).toEqual(["cherry", "banana", "apple"]);
      expect(history[1]).toEqual(removed);
    });

    it("restoreItem does not duplicate an item that is already there", async () => {
      await seed();
      const [cherry] = await searchHistoryService.getSearchHistory();
      await searchHistoryService.restoreItem(cherry);
      expect(await searchHistoryService.getSearchHistory()).toHaveLength(3);
    });

    it("both throw on storage failure (a failed read never becomes a write)", async () => {
      await seed();
      const setItem = jest.spyOn(AsyncStorage, "setItem");
      setItem.mockClear();
      jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
      await expect(searchHistoryService.removeItem("banana")).rejects.toThrow("disk");
      jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
      await expect(
        searchHistoryService.restoreItem({ ...makeItem("X"), id: "x", timestamp: 1 } as SearchHistoryItem)
      ).rejects.toThrow("disk");
      expect(setItem).not.toHaveBeenCalled();
      expect(await searchHistoryService.getSearchHistory()).toHaveLength(3);
    });
  });

  it("saveSearch resolves null when storage fails, without alerting", async () => {
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.saveSearch(makeItem("Apple"))).resolves.toBeNull();
    expect(await searchHistoryService.getSearchHistory()).toEqual([]);
  });

  it("getSearchHistory rejects when storage fails (never an empty history)", async () => {
    // Once per call: mockRestore() on the storage mock's own jest.fn would erase its implementation.
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.getSearchHistory()).rejects.toThrow("disk");
  });

  it("a failed read does not let saveSearch overwrite the stored history", async () => {
    const id = await searchHistoryService.saveSearch(makeItem("Apple"));
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));

    await expect(searchHistoryService.saveSearch(makeItem("Banana"))).resolves.toBeNull();
    expect((await searchHistoryService.getSearchHistory()).map((item) => item.id)).toEqual([id]);
  });
  describe("migrations", () => {
    const summary = {
      macros: { protein: 1, carbs: 2, fat: 3, fiber: 4, sugar: 5 },
      vitamins: [],
      minerals: [],
      warnings: [],
      tips: [],
    };
    const zeroMinerals = {
      calcium: 0,
      iron: 0,
      magnesium: 0,
      phosphorus: 0,
      potassium: 0,
      sodium: 0,
      zinc: 0,
      selenium: 0,
    };

    it("v0 summary-only items get unknown (null) minerals and vitamins, never 0", async () => {
      await AsyncStorage.setItem(
        SEARCH_HISTORY_KEY,
        JSON.stringify([{ id: "old", timestamp: 1, foodName: "Dal", weight: 100, calories: 120, summary }])
      );
      const [item] = await searchHistoryService.getSearchHistory();
      expect(item.nutritionData.minerals.potassium).toBeNull();
      expect(item.nutritionData.minerals.calcium).toBeNull();
      expect(item.nutritionData.vitamins.vitaminC).toBeNull();
      expect(item.nutritionData.macros.protein).toBe(1);
      expect(item.nutritionData.renalDiet.overallSafetyFlag).toBeUndefined();
      expect(JSON.parse((await AsyncStorage.getItem(SEARCH_HISTORY_KEY)) as string).schemaVersion).toBe(3);
    });

    it("v1 → v2 nulls the backfilled zeros of summary-only items", async () => {
      const backfilled = {
        id: "v1",
        timestamp: 2,
        foodName: "Dal",
        weight: 100,
        calories: 120,
        summary,
        nutritionData: {
          macros: summary.macros,
          vitamins: { vitaminA: 0, vitaminC: 0, folate: 0 },
          minerals: zeroMinerals,
          renalDiet: { suitableForKidneyDisease: false, primaryConcerns: [], warnings: [] },
        },
      };
      await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ schemaVersion: 1, items: [backfilled] }));

      const [item] = await searchHistoryService.getSearchHistory();
      expect(Object.values(item.nutritionData.minerals).every((v) => v === null)).toBe(true);
      expect(Object.values(item.nutritionData.vitamins).every((v) => v === null)).toBe(true);
      expect(item.nutritionData.macros.protein).toBe(1);
      const stored = JSON.parse((await AsyncStorage.getItem(SEARCH_HISTORY_KEY)) as string);
      expect(stored.schemaVersion).toBe(3);
      expect(stored.items[0].nutritionData.minerals.potassium).toBeNull();
    });

    it("v1 → v3 leaves real analyses alone (non-zero minerals, or no summary); summary zeros are placeholders", async () => {
      // A summary-only origin with all-zero minerals is a placeholder even with a flag (v3).
      const flagged = {
        id: "flagged",
        timestamp: 3,
        foodName: "Cucumber",
        weight: 100,
        calories: 15,
        summary,
        nutritionData: {
          macros: summary.macros,
          vitamins: {},
          minerals: zeroMinerals,
          renalDiet: { overallSafetyFlag: "safe" },
        },
      };
      const measured = {
        id: "measured",
        timestamp: 4,
        foodName: "Banana",
        weight: 100,
        calories: 90,
        summary,
        nutritionData: {
          macros: summary.macros,
          vitamins: {},
          minerals: { ...zeroMinerals, potassium: 358 },
          renalDiet: {},
        },
      };
      const noSummary = {
        id: "nosummary",
        timestamp: 5,
        foodName: "Water",
        weight: 100,
        calories: 0,
        nutritionData: { macros: summary.macros, vitamins: {}, minerals: zeroMinerals, renalDiet: {} },
      };
      await AsyncStorage.setItem(
        SEARCH_HISTORY_KEY,
        JSON.stringify({ schemaVersion: 1, items: [flagged, measured, noSummary] })
      );

      const byId = Object.fromEntries((await searchHistoryService.getSearchHistory()).map((i) => [i.id, i]));
      expect(byId.flagged.nutritionData.minerals.potassium).toBeNull();
      expect(byId.flagged.nutritionData.renalDiet.overallSafetyFlag).toBeUndefined();
      expect(byId.measured.nutritionData.minerals.potassium).toBe(358);
      expect(byId.measured.nutritionData.minerals.sodium).toBe(0);
      expect(byId.nosummary.nutritionData.minerals.potassium).toBe(0);
    });

    // Exactly what older builds wrote for summary-only items (commit 1f2cf32 and before).
    const placeholder = {
      id: "placeholder",
      timestamp: 6,
      imageUri: "",
      foodName: "Old khichdi",
      weight: 150,
      calories: 210,
      summary,
      nutritionData: {
        macros: summary.macros,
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
        minerals: zeroMinerals,
        renalDiet: {
          suitableForKidneyDisease: true,
          overallSafetyFlag: "caution",
          primaryConcerns: [],
          potassiumLevel: "low",
          phosphorusLevel: "low",
          sodiumLevel: "low",
          proteinLevel: "moderate",
          recommendation: "Migrated from older data format - detailed information may be limited",
          warnings: [],
          modifications: "",
        },
      },
    };

    it("v2 → v3 nulls a placeholder item's minerals and vitamins and removes its stored flags", async () => {
      await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ schemaVersion: 2, items: [placeholder] }));

      const [item] = await searchHistoryService.getSearchHistory();
      expect(Object.values(item.nutritionData.minerals).every((v) => v === null)).toBe(true);
      expect(Object.values(item.nutritionData.vitamins).every((v) => v === null)).toBe(true);
      expect(item.nutritionData.macros.protein).toBe(1);
      const renal = item.nutritionData.renalDiet as unknown as Record<string, unknown>;
      for (const flag of ["overallSafetyFlag", "potassiumLevel", "phosphorusLevel", "sodiumLevel", "proteinLevel"]) {
        expect(renal).not.toHaveProperty(flag);
      }
      expect(renal.suitableForKidneyDisease).toBe(false);
      const stored = JSON.parse((await AsyncStorage.getItem(SEARCH_HISTORY_KEY)) as string);
      expect(stored.schemaVersion).toBe(3);
      expect(stored.items[0].nutritionData.minerals.potassium).toBeNull();
      expect(stored.items[0].nutritionData.renalDiet.overallSafetyFlag).toBeUndefined();
    });

    it("v2 → v3 matches the migration marker without a summary", async () => {
      const { summary: _summary, ...noSummary } = placeholder;
      await AsyncStorage.setItem(
        SEARCH_HISTORY_KEY,
        JSON.stringify({ schemaVersion: 2, items: [{ ...noSummary, id: "marked" }] })
      );
      const [item] = await searchHistoryService.getSearchHistory();
      expect(item.nutritionData.minerals.sodium).toBeNull();
      expect(item.nutritionData.renalDiet.overallSafetyFlag).toBeUndefined();
    });

    it("v2 → v3 leaves a real caution analysis with non-zero minerals untouched", async () => {
      const real = {
        id: "real",
        timestamp: 7,
        imageUri: "",
        foodName: "Dal",
        weight: 200,
        calories: 230,
        nutritionData: {
          macros: summary.macros,
          vitamins: { vitaminC: 2 },
          minerals: { ...zeroMinerals, potassium: 420, phosphorus: 180, sodium: 300 },
          renalDiet: {
            suitableForKidneyDisease: false,
            overallSafetyFlag: "caution",
            primaryConcerns: ["potassium"],
            potassiumLevel: "moderate",
            phosphorusLevel: "moderate",
            sodiumLevel: "moderate",
            proteinLevel: "moderate",
            recommendation: "Half a katori.",
            warnings: [],
            modifications: "",
          },
        },
      };
      await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ schemaVersion: 2, items: [real] }));
      const [item] = await searchHistoryService.getSearchHistory();
      expect(item).toEqual(real);
    });
  });
});
