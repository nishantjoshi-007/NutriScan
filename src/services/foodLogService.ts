import { FoodLogEntry, DailyFoodLog } from "../types/foodLog";
import { SearchHistoryItem } from "../types/searchHistory";
import searchHistoryService from "./searchHistoryService";
import { logger } from "../utils/logger";
import { defineStore, readStore, writeStore, clearStore } from "./storage";
import { isValidLocalDateString, timestampToLocalDateString, toLocalDateString } from "../utils/date";

/**
 * Daily food log in AsyncStorage. Entries are keyed by `date` = the device's local calendar day.
 *
 * Schema versions
 *  0 → bare array; `date` came from `toISOString()`, i.e. the UTC day (an evening entry in
 *      New York was filed under the next day)
 *  1 → envelope; `date` recomputed from `timestamp` where the stored value was the UTC day
 */
const FOOD_LOG_STORE = defineStore<FoodLogEntry>({
  key: "@NutriScan:FoodLog",
  version: 1,
  migrations: [
    // 0 → 1: fix UTC-derived dates. Only touch entries whose date equals the UTC day of their
    // timestamp (that is how the bug produced them); a user-chosen past date is left alone.
    (items) =>
      items.map((raw) => {
        const e = raw as FoodLogEntry;
        if (typeof e.timestamp !== "number") return e;
        const utcDay = new Date(e.timestamp).toISOString().split("T")[0];
        const localDay = timestampToLocalDateString(e.timestamp);
        return e.date === utcDay && utcDay !== localDay ? { ...e, date: localDay } : e;
      }),
  ],
  isValid: (item): item is FoodLogEntry => {
    const e = item as Partial<FoodLogEntry>;
    return typeof e?.id === "string" && isValidLocalDateString(e.date) && typeof e.foodName === "string";
  },
});

const EMPTY_TOTALS = { weight: 0, calories: 0, potassium: 0, phosphorus: 0, sodium: 0 };

function sumEntries(entries: FoodLogEntry[]): DailyFoodLog["totalNutrients"] {
  return entries.reduce(
    (totals, entry) => ({
      weight: totals.weight + (entry.weight || 0),
      calories: totals.calories + (entry.calories || 0),
      potassium: totals.potassium + (entry.potassium || 0),
      phosphorus: totals.phosphorus + (entry.phosphorus || 0),
      sodium: totals.sodium + (entry.sodium || 0),
    }),
    { ...EMPTY_TOTALS }
  );
}

class FoodLogService {
  private static instance: FoodLogService;

  public static getInstance(): FoodLogService {
    if (!FoodLogService.instance) {
      FoodLogService.instance = new FoodLogService();
    }
    return FoodLogService.instance;
  }

  /** Add an entry. Throws on storage failure. Returns the stored entry. */
  async addFoodEntry(entry: Omit<FoodLogEntry, "id" | "timestamp">): Promise<FoodLogEntry> {
    if (!isValidLocalDateString(entry.date)) {
      throw new Error(`Food log date must be YYYY-MM-DD, got "${entry.date}"`);
    }
    const existing = await this.getAllFoodLog();
    const newEntry: FoodLogEntry = { ...entry, id: this.generateId(), timestamp: Date.now() };
    await writeStore(FOOD_LOG_STORE, [...existing, newEntry]);
    logger.debug("Food entry added to log:", newEntry.foodName);
    return newEntry;
  }

  /**
   * Throws on storage failure. Every write below starts from this read, so swallowing the error
   * here would turn a transient read failure into a wiped log on the next add or delete (D-037).
   */
  async getAllFoodLog(): Promise<FoodLogEntry[]> {
    return readStore(FOOD_LOG_STORE);
  }

  /** Throws on storage failure. */
  async getFoodLogForDate(date: string): Promise<DailyFoodLog> {
    const entries = (await this.getAllFoodLog()).filter((entry) => entry.date === date);
    return { date, entries, totalNutrients: sumEntries(entries) };
  }

  /** All days with entries, most recent first. */
  async getDailyFoodLogs(): Promise<DailyFoodLog[]> {
    const all = await this.getAllFoodLog();
    const byDate = new Map<string, FoodLogEntry[]>();
    for (const entry of all) {
      byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);
    }
    return [...byDate.keys()]
      .sort((a, b) => b.localeCompare(a))
      .map((date) => {
        const entries = byDate.get(date)!;
        return { date, entries, totalNutrients: sumEntries(entries) };
      });
  }

  /** Throws on storage failure. */
  async deleteFoodEntry(id: string): Promise<void> {
    const all = await this.getAllFoodLog();
    await writeStore(
      FOOD_LOG_STORE,
      all.filter((entry) => entry.id !== id)
    );
    logger.debug("Food entry deleted:", id);
  }

  /** Throws on storage failure. */
  async updateFoodEntry(id: string, updates: Partial<FoodLogEntry>): Promise<void> {
    const all = await this.getAllFoodLog();
    await writeStore(
      FOOD_LOG_STORE,
      all.map((entry) => (entry.id === id ? { ...entry, ...updates } : entry))
    );
  }

  async createEntryFromSearchHistory(
    item: SearchHistoryItem,
    date: string = toLocalDateString()
  ): Promise<FoodLogEntry> {
    return this.addFoodEntry({
      date,
      foodName: item.foodName,
      weight: item.weight,
      calories: item.calories,
      potassium: item.nutritionData.minerals.potassium,
      phosphorus: item.nutritionData.minerals.phosphorus,
      sodium: item.nutritionData.minerals.sodium,
      nutritionDataId: item.id,
    });
  }

  async getFullNutritionData(entry: FoodLogEntry) {
    if (entry.nutritionDataId) {
      const history = await searchHistoryService.getSearchHistory();
      const historyItem = history.find((item) => item.id === entry.nutritionDataId);
      if (historyItem) return historyItem.nutritionData;
    }
    return entry.customNutritionData || null;
  }

  async clearAllFoodLog(): Promise<void> {
    await clearStore(FOOD_LOG_STORE);
    logger.debug("All food log cleared");
  }

  private generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 11);
  }

  /** "Today" / "Yesterday" / "N days ago" / short date, relative to the device's local day. */
  formatDate(dateString: string, t?: (key: string) => string): string {
    const today = toLocalDateString();
    const diffDays = Math.round(
      (new Date(`${today}T00:00:00`).getTime() - new Date(`${dateString}T00:00:00`).getTime()) / 86_400_000
    );
    if (diffDays === 0) return t ? t("foodLog.today") : "Today";
    if (diffDays === 1) return t ? t("foodLog.yesterday") : "Yesterday";
    if (diffDays > 1 && diffDays <= 7) return t ? `${diffDays} ${t("foodLog.daysAgo")}` : `${diffDays} days ago`;
    return new Date(`${dateString}T00:00:00`).toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
}

export default FoodLogService.getInstance();
