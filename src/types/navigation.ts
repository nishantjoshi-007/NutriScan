import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { ModelEstimate } from "./analysis";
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
  /** Free-text food entry. */
  TextSearch: undefined;
  RecipeSearch: undefined;
  RecipeDetails: {
    recipeName: string;
    servings?: number;
    /** Pre-generated list image, if any. */
    imageUrl?: string;
  };
  Reminders: undefined;
  Results: ResultsParams;
  // ---- Rebuild routes (D-046 screen inventory). ----
  /** Dish confirmation: candidates from a photo, a typed query or a barcode. Exactly one input is set. */
  Confirm: { photoUri?: string; query?: string; barcode?: string };
  /** Portion picker for a confirmed dish (or the model's unverified reading when `foodId` is null). */
  Portion: PortionParams;
  /** Barcode scanner. */
  Barcode: undefined;
  /** Usual-day editor for the active person (or `personId`). */
  UsualDay: { personId?: string } | undefined;
  /** Person switcher, presented as a form sheet. */
  PersonSwitcher: undefined;
  /** Add or edit a reminder, presented as a form sheet. */
  AddReminder: { reminderId?: string } | undefined;
  Settings: undefined;
  /** Development-only component gallery (registered in App.tsx when `__DEV__`). */
  KitGallery: undefined;
};

/**
 * Where a result came from. `foodLog` is no longer produced (the food log was removed, D-042), but
 * search-history items saved before the removal may still carry it; Results treats it like `history`.
 */
export type ResultsSource = "camera" | "text" | "history" | "recipe" | "foodLog" | "barcode";

export interface PortionParams {
  /** Food-table id, or null when showing the model's unverified reading. */
  foodId: string | null;
  /** Display name (EN) for the header; Gujarati comes from the table when present. */
  dishName: string;
  photoUri?: string;
  /** Prefilled grams: the model's portion guess, a table portion, or the barcode serving. */
  suggestedGrams?: number;
  /** Present only when `foodId` is null. */
  modelEstimate?: ModelEstimate;
  source: ResultsSource;
}

export interface ResultsParams {
  source: ResultsSource;
  /** Grams analysed (camera / text request, or the stored weight). */
  weight: number;
  /** Camera photo to analyse or to show. */
  imageUri?: string;
  /** Text description to analyse (source "text") or the label to show (recipe). */
  searchText?: string;
  /** Present when the analysis already exists; absent means Results must call the model. */
  nutritionData?: NutritionData | null;
  /** Stored name for items opened from history (model name wins when present). */
  foodName?: string;
  /** Search-history id for items opened from history, so images link by id. */
  historyId?: string;
  // ---- Results v2 fields. The fields above stay for search-history items saved before the rebuild,
  // which open through `nutritionData` (HomeScreen `openHistory`). ----
  /** Food-table id of the confirmed dish; null for an unverified model estimate. */
  foodId?: string | null;
  /** Grams chosen on the Portion screen. */
  grams?: number;
  /** Present only when `foodId` is null. */
  modelEstimate?: ModelEstimate;
  photoUri?: string;
  barcode?: string;
}

/** Props for a screen registered in the stack. */
export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;
