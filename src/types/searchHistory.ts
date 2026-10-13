import type { NutritionData } from "./nutrition";
import type { ModelEstimate } from "./analysis";
import type { ResultsSource } from "./navigation";
import type { Band } from "../utils/verdict";

/** NutritionData without the fields SearchHistoryItem / FoodLogEntry carry at the top level. */
export type StoredNutrition = Omit<NutritionData, "food" | "calories" | "weight" | "confidence" | "imageUrl">;

export interface SearchHistoryItem {
  id: string;
  timestamp: number;
  imageUri: string;
  generatedImageUrl?: string; // AI-generated image URL (persisted)
  weight: number;
  foodName: string;
  calories: number;
  confidence?: number;
  searchText?: string; // Optional text search query
  searchType?: "food_scan" | "text_search" | "recipe" | "barcode"; // Type of search performed
  recipeServings?: number; // For recipe searches
  /** Full analysis minus the identity fields kept on the item itself. */
  nutritionData: StoredNutrition;
  /**
   * Rebuild analysis (Phase 11): what is needed to recompute the result from the food table or the
   * stored estimate. Present on items saved by the new Results screen; absent on older items, which
   * open through `nutritionData`. Unknown values in `nutritionData` of these items are stored as null.
   */
  analysis?: StoredAnalysis;
  /** Legacy, no longer written (Phase 6); kept optional so old items still type-check. */
  summary?: {
    macros: {
      protein: number;
      carbs: number;
      fat: number;
      fiber: number;
      sugar: number;
    };
    vitamins: { name: string; amount: string; dailyValue: string }[];
    minerals: { name: string; amount: string; dailyValue: string }[];
    warnings: string[];
    tips: string[];
  };
}

export interface StoredAnalysis {
  /** Food-table id, or null for a model estimate or a package label. */
  foodId: string | null;
  grams: number;
  /** Where the check started (camera, text, barcode, recipe). */
  source: ResultsSource;
  /** Gujarati name when the table has one. */
  dishNameGu?: string | null;
  /** The model's (or the label's) per-100 g numbers, when `foodId` is null. */
  modelEstimate?: ModelEstimate;
  barcode?: string;
  /** `servingVerdict().overall` when saved, for the recent list. */
  band: Band;
}

export interface SearchHistoryService {
  saveSearch: (item: Omit<SearchHistoryItem, "id" | "timestamp">) => Promise<void>;
  getSearchHistory: () => Promise<SearchHistoryItem[]>;
  deleteSearchItem: (id: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  getSearchStats: () => Promise<{ totalSearches: number; thisWeek: number; thisMonth: number }>;
}
