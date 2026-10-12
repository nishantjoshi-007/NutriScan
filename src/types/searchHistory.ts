import type { NutritionData } from "./nutrition";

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
  searchType?: "food_scan" | "text_search" | "recipe"; // Type of search performed
  recipeServings?: number; // For recipe searches
  /** Full analysis minus the identity fields kept on the item itself. */
  nutritionData: StoredNutrition;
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

export interface SearchHistoryService {
  saveSearch: (item: Omit<SearchHistoryItem, "id" | "timestamp">) => Promise<void>;
  getSearchHistory: () => Promise<SearchHistoryItem[]>;
  deleteSearchItem: (id: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  getSearchStats: () => Promise<{ totalSearches: number; thisWeek: number; thisMonth: number }>;
}
