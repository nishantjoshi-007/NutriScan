import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { NutritionData } from "./nutrition";

/**
 * Route params. Every screen receives typed `ScreenProps<"Name">`; no screen calls
 * `useNavigation()` untyped. Results carries the analysis (or what is needed to run one),
 * never derived display fields: calories, confidence and the legacy `summary` come from
 * `nutritionData`.
 */
export type RootStackParamList = {
  Home: undefined;
  Camera: undefined;
  /** A captured photo to weigh. */
  WeightInput: { imageUri: string };
  /** Free-text food entry. */
  TextSearch: undefined;
  RecipeSearch: undefined;
  RecipeDetails: {
    recipeName: string;
    servings?: number;
    /** Pre-generated list image, if any. */
    imageUrl?: string;
  };
  FoodLog: undefined;
  Reminders: undefined;
  Results: ResultsParams;
  /** Development-only component gallery (registered in App.tsx when `__DEV__`). */
  KitGallery: undefined;
};

export type ResultsSource = "camera" | "text" | "history" | "recipe" | "foodLog";

export interface ResultsParams {
  source: ResultsSource;
  /** Grams analysed (camera / text request, or the stored weight). */
  weight: number;
  /** Camera photo to analyse or to show. */
  imageUri?: string;
  /** Text description to analyse (source "text") or the label to show (recipe / food log). */
  searchText?: string;
  /** Present when the analysis already exists; absent means Results must call the model. */
  nutritionData?: NutritionData | null;
  /** Stored name for items opened from history / food log (model name wins when present). */
  foodName?: string;
  /** Search-history id for items opened from history, so images link by id. */
  historyId?: string;
  /** AI-generated image to show and persist. */
  generatedImageUrl?: string;
}

/** Props for a screen registered in the stack. */
export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;
