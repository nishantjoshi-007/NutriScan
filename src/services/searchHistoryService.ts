import { SearchHistoryItem, StoredNutrition } from "../types/searchHistory";
import { logger } from "../utils/logger";
import { normalizeFoodName } from "../utils/foodName";
import { clearStore, defineStore, readStore, writeStore } from "./storage";

/**
 * Search history (last 50 analyses) in AsyncStorage. Never shows UI; callers own alerts.
 * Reads throw on storage failure (D-037): a failed read must never look like an empty history, and
 * a write after a failed read would overwrite the store.
 *
 * Schema versions
 *  0 → bare array. Very old items only had `summary`; `nutritionData` is synthesised for them
 *      with an *unknown* safety flag (no `overallSafetyFlag`), never "safe", and unknown (null)
 *      minerals and vitamins.
 *  1 → envelope. The v0 → v1 backfill used to write 0 for every mineral and vitamin, which read as
 *      a measured "Low".
 *  2 → those synthesised zeros are null (unknown).
 */
const MAX_ITEMS = 50;

type LegacyItem = Partial<SearchHistoryItem> & {
  summary?: SearchHistoryItem["summary"];
};

const VITAMIN_KEYS = [
  "vitaminA",
  "vitaminC",
  "vitaminD",
  "vitaminE",
  "vitaminK",
  "vitaminB1",
  "vitaminB2",
  "vitaminB3",
  "vitaminB6",
  "vitaminB12",
  "folate",
] as const;
const MINERAL_KEYS = ["calcium", "iron", "magnesium", "phosphorus", "potassium", "sodium", "zinc", "selenium"] as const;

/**
 * Unknown values as null. The legacy type says number; readers (dishAnalysis `amountsFromLegacy`)
 * treat null as "Not available", never as 0.
 */
function unknowns<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, null])) as unknown as Record<K, number>;
}

function synthesiseNutrition(item: LegacyItem): StoredNutrition {
  return {
    macros: item.summary?.macros ?? unknowns(["protein", "carbs", "fat", "fiber", "sugar"] as const),
    vitamins: unknowns(VITAMIN_KEYS),
    minerals: unknowns(MINERAL_KEYS),
    // Deliberately no overallSafetyFlag / levels: the UI renders these as "Not assessed".
    renalDiet: {
      suitableForKidneyDisease: false,
      overallSafetyFlag: undefined as unknown as StoredNutrition["renalDiet"]["overallSafetyFlag"],
      primaryConcerns: [],
      potassiumLevel: undefined as unknown as StoredNutrition["renalDiet"]["potassiumLevel"],
      phosphorusLevel: undefined as unknown as StoredNutrition["renalDiet"]["phosphorusLevel"],
      sodiumLevel: undefined as unknown as StoredNutrition["renalDiet"]["sodiumLevel"],
      proteinLevel: undefined as unknown as StoredNutrition["renalDiet"]["proteinLevel"],
      recommendation: "",
      warnings: item.summary?.warnings ?? [],
      modifications: item.summary?.tips?.join(". ") ?? "",
    },
  };
}

/** A v1 item whose minerals are the v0 → v1 backfill's zeros: summary-only origin, all 0, no flag. */
function hasBackfilledZeros(item: LegacyItem): boolean {
  const minerals = item.nutritionData?.minerals as Record<string, unknown> | undefined;
  if (!item.summary || !minerals) return false;
  const allZero = MINERAL_KEYS.every((k) => minerals[k] === 0);
  return allZero && !item.nutritionData?.renalDiet?.overallSafetyFlag;
}

const HISTORY_STORE = defineStore<SearchHistoryItem>({
  key: "@NutriScan:SearchHistory",
  version: 2,
  migrations: [
    // 0 → 1: backfill nutritionData for summary-only items.
    (items) =>
      items.map((raw) => {
        const item = raw as LegacyItem;
        return item.nutritionData ? item : { ...item, nutritionData: synthesiseNutrition(item) };
      }),
    // 1 → 2: the old backfill wrote 0 for minerals and vitamins; those are unknown, not "none".
    (items) =>
      items.map((raw) => {
        const item = raw as LegacyItem;
        if (!hasBackfilledZeros(item) || !item.nutritionData) return item;
        return {
          ...item,
          nutritionData: { ...item.nutritionData, minerals: unknowns(MINERAL_KEYS), vitamins: unknowns(VITAMIN_KEYS) },
        };
      }),
  ],
  isValid: (item): item is SearchHistoryItem => {
    const i = item as Partial<SearchHistoryItem>;
    return typeof i?.id === "string" && typeof i.timestamp === "number" && typeof i.foodName === "string";
  },
});

class SearchHistoryService {
  private static instance: SearchHistoryService;

  public static getInstance(): SearchHistoryService {
    if (!SearchHistoryService.instance) {
      SearchHistoryService.instance = new SearchHistoryService();
    }
    return SearchHistoryService.instance;
  }

  /** Save a result. Returns the new id, or null on failure (logged). */
  async saveSearch(item: Omit<SearchHistoryItem, "id" | "timestamp">): Promise<string | null> {
    try {
      const existing = await this.read();
      const newItem: SearchHistoryItem = { ...item, id: this.generateId(), timestamp: Date.now() };
      await writeStore(HISTORY_STORE, [newItem, ...existing].slice(0, MAX_ITEMS));
      logger.debug("Search saved to history:", newItem.foodName);
      return newItem.id;
    } catch (error) {
      logger.error("Failed to save search to history:", error);
      return null;
    }
  }

  /** Most recent first. Throws on storage failure so the screen can show an error, not "no scans". */
  async getSearchHistory(): Promise<SearchHistoryItem[]> {
    return this.read();
  }

  /** Throws on storage failure. */
  async deleteSearchItem(id: string): Promise<void> {
    try {
      const history = await this.read();
      await writeStore(
        HISTORY_STORE,
        history.filter((item) => item.id !== id)
      );
      logger.debug("Search item deleted from history:", id);
    } catch (error) {
      logger.error("Failed to delete search item:", error);
      throw error;
    }
  }

  /** Throws on storage failure. */
  async clearAllHistory(): Promise<void> {
    try {
      await clearStore(HISTORY_STORE);
    } catch (error) {
      logger.error("Failed to clear search history:", error);
      throw error;
    }
  }

  /** Throws on storage failure (zeros would read as "nothing scanned"). */
  async getSearchStats(): Promise<{ totalSearches: number; thisWeek: number; thisMonth: number }> {
    const history = await this.read();
    const now = Date.now();
    const week = now - 7 * 86_400_000;
    const month = now - 30 * 86_400_000;
    return {
      totalSearches: history.length,
      thisWeek: history.filter((i) => i.timestamp > week).length,
      thisMonth: history.filter((i) => i.timestamp > month).length,
    };
  }

  async updateGeneratedImageUrl(id: string, generatedImageUrl: string): Promise<void> {
    try {
      const history = await this.read();
      await writeStore(
        HISTORY_STORE,
        history.map((item) => (item.id === id ? { ...item, generatedImageUrl } : item))
      );
    } catch (error) {
      logger.error("Failed to update generated image URL:", error);
    }
  }

  /** First stored image for the same (normalised) food name, regardless of weight. */
  async findGeneratedImageForFood(foodName: string): Promise<string | null> {
    try {
      const target = normalizeFoodName(foodName);
      const hit = (await this.read()).find((i) => i.generatedImageUrl && normalizeFoodName(i.foodName) === target);
      return hit?.generatedImageUrl ?? null;
    } catch (error) {
      logger.error("Failed to find generated image for food:", error);
      return null;
    }
  }

  /** Give every image-less item with the same food name this image. */
  async updateImageForSameFood(foodName: string, generatedImageUrl: string): Promise<void> {
    try {
      const target = normalizeFoodName(foodName);
      const history = await this.read();
      let changed = false;
      const updated = history.map((item) => {
        if (!item.generatedImageUrl && normalizeFoodName(item.foodName) === target) {
          changed = true;
          return { ...item, generatedImageUrl };
        }
        return item;
      });
      if (changed) await writeStore(HISTORY_STORE, updated);
    } catch (error) {
      logger.error("Failed to update images for same food:", error);
    }
  }

  formatTimestamp(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    const daysDiff = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
    if (daysDiff < 7) return date.toLocaleDateString([], { weekday: "short" });
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  private async read(): Promise<SearchHistoryItem[]> {
    const items = await readStore(HISTORY_STORE);
    return items.sort((a, b) => b.timestamp - a.timestamp);
  }

  private generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 11);
  }
}

export default SearchHistoryService.getInstance();
