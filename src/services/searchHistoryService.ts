import { SearchHistoryItem, StoredNutrition } from "../types/searchHistory";
import { MIGRATED_RECOMMENDATION } from "../utils/dishAnalysis";
import { logger } from "../utils/logger";
import { defineStore, readStore, writeStore } from "./storage";

/**
 * Search history (last 500 analyses, D-057) in AsyncStorage. Never shows UI; callers own alerts.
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
 *  3 → older builds also wrote placeholder items (every mineral 0, `overallSafetyFlag: "caution"`,
 *      levels "low", recommendation "Migrated from older data format…"), which v2 missed because of
 *      the flag. Those and any summary-only item with K, P and Na all 0 get null minerals and
 *      vitamins and lose their stored flags (unknown, never "safe" or "low").
 */
/** Newest kept; older ones are pruned on save (D-057: 500 items of stored JSON stay well under a megabyte). */
export const MAX_HISTORY_ITEMS = 500;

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

/**
 * A placeholder item (schema v3): K, P and Na all exactly 0, and either a legacy `summary` (whatever
 * its flag) or the "Migrated from older data format" recommendation. Same rule as dishAnalysis
 * `hasPlaceholderMinerals` minus its no-flag case, which v2 already handled for summary items.
 */
function isPlaceholder(item: LegacyItem): boolean {
  const data = item.nutritionData as { minerals?: Record<string, unknown>; renalDiet?: { recommendation?: unknown } };
  const minerals = data?.minerals;
  if (!minerals || minerals.potassium !== 0 || minerals.phosphorus !== 0 || minerals.sodium !== 0) return false;
  const recommendation = data.renalDiet?.recommendation;
  return !!item.summary || (typeof recommendation === "string" && MIGRATED_RECOMMENDATION.test(recommendation));
}

/** The stored renalDiet without its flags: no overall flag, no levels, never "suitable". */
function withoutFlags(renalDiet: StoredNutrition["renalDiet"] | undefined): StoredNutrition["renalDiet"] {
  const rest = { ...(renalDiet ?? {}) } as Partial<StoredNutrition["renalDiet"]>;
  delete rest.overallSafetyFlag;
  delete rest.potassiumLevel;
  delete rest.phosphorusLevel;
  delete rest.sodiumLevel;
  delete rest.proteinLevel;
  return { ...rest, suitableForKidneyDisease: false } as StoredNutrition["renalDiet"];
}

const HISTORY_STORE = defineStore<SearchHistoryItem>({
  key: "@NutriScan:SearchHistory",
  version: 3,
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
    // 2 → 3: placeholder items that v2 skipped because they carried a made-up flag.
    (items) =>
      items.map((raw) => {
        const item = raw as LegacyItem;
        if (!item.nutritionData || !isPlaceholder(item)) return item;
        return {
          ...item,
          nutritionData: {
            ...item.nutritionData,
            minerals: unknowns(MINERAL_KEYS),
            vitamins: unknowns(VITAMIN_KEYS),
            renalDiet: withoutFlags(item.nutritionData.renalDiet),
          },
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
      await writeStore(HISTORY_STORE, [newItem, ...existing].slice(0, MAX_HISTORY_ITEMS));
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

  /**
   * Remove one check (History, Edit → confirm). Returns the removed item so the screen can offer
   * Undo, or null when no item has that id (already gone). Throws on storage failure.
   */
  async removeItem(id: string): Promise<SearchHistoryItem | null> {
    const items = await this.read();
    const removed = items.find((item) => item.id === id) ?? null;
    if (!removed) return null;
    await writeStore(
      HISTORY_STORE,
      items.filter((item) => item.id !== id)
    );
    logger.debug("Search item removed from history");
    return removed;
  }

  /**
   * Undo a removal: put the item back with its own id and timestamp, so it returns to the same place
   * in the list. Nothing happens when an item with that id is already there. The cap still applies.
   * Throws on storage failure.
   */
  async restoreItem(item: SearchHistoryItem): Promise<void> {
    const items = await this.read();
    if (items.some((existing) => existing.id === item.id)) return;
    const next = [...items, item].sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_HISTORY_ITEMS);
    await writeStore(HISTORY_STORE, next);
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
