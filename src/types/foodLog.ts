import type { StoredNutrition } from "./searchHistory";

export interface FoodLogEntry {
  id: string;
  date: string; // YYYY-MM-DD format
  foodName: string;
  weight: number; // in grams
  calories: number; // calories
  // Key nutrients shown by default
  potassium: number; // mg
  phosphorus: number; // mg
  sodium: number; // mg
  // Reference to full nutrition data (either from search history or custom)
  nutritionDataId?: string; // ID of the SearchHistoryItem if it exists
  customNutritionData?: StoredNutrition;
  timestamp: number; // When this entry was logged
}

export interface DailyFoodLog {
  date: string; // YYYY-MM-DD
  entries: FoodLogEntry[];
  totalNutrients: {
    weight: number;
    calories: number;
    potassium: number;
    phosphorus: number;
    sodium: number;
  };
}

export interface FoodLogCardProps {
  entry: FoodLogEntry;
  onPress: () => void;
  onDelete: () => void;
}

export interface DailyLogCardProps {
  dailyLog: DailyFoodLog;
  onEntryPress: (entry: FoodLogEntry) => void;
  onEntryDelete: (entryId: string) => void;
}
