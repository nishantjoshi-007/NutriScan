import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { ModelEstimate, WebSource } from "./analysis";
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
  /**
   * A photo: dish confirmation (food-table candidates and the model's reading). A typed query ("Ask AI",
   * D-061): only the waiting screen of the web lookup, which replaces itself with Portion. Exactly one input is set.
   */
  Confirm: { photoUri?: string; query?: string; barcode?: string };
  /** Portion picker for a confirmed dish (or the model's unverified reading when `foodId` is null). */
  Portion: PortionParams;
  /** Barcode scanner. */
  Barcode: undefined;
  /** Usual-day editor (one person, D-059). */
  UsualDay: undefined;
  /** Add or edit a reminder, presented as a form sheet. */
  AddReminder: { reminderId?: string } | undefined;
  Settings: undefined;
  /**
   * Every saved check (D-057). `removeId` comes back from the HistoryRemove sheet when the user
   * confirms; History removes the item and offers Undo, then clears the param.
   */
  History: { removeId?: string } | undefined;
  /** Confirm sheet for removing one check from History (Keep / Remove). */
  HistoryRemove: { id: string };
  /** Development-only component gallery (registered in App.tsx when `__DEV__`). */
  KitGallery: undefined;
};

/**
 * Where a result came from. `foodLog` is no longer produced (the food log was removed, D-042), but
 * search-history items saved before the removal may still carry it; Results treats it like `history`.
 */
export type ResultsSource = "camera" | "text" | "history" | "recipe" | "foodLog" | "barcode";

/**
 * A typed "Ask AI" answer (D-061), carried from the lookup to Portion and Results. Held in navigation
 * params only: the sources and Google's search chip are shown with the fresh answer and never stored.
 */
export interface AiLookupParams {
  /** What the user typed. */
  query: string;
  /**
   * One estimate per state, each with `state` and `basis` set: dry and cooked for a food sold dry,
   * otherwise a single entry. Never empty.
   */
  estimates: ModelEstimate[];
  /** Index into `estimates` when the typed text states the state, or there is only one; else null (the user picks). */
  preselected: number | null;
  /** Dish name in Gujarati script, when the app is in Gujarati. */
  dishNameGu?: string | null;
  sources: WebSource[];
  /** Google's Search Suggestions chip (HTML + CSS), which its terms require next to a grounded answer. */
  searchSuggestionHtml?: string;
}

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
  /** A typed "Ask AI" answer: the estimate comes from `aiLookup.estimates` (the state the user picks), not `modelEstimate`. */
  aiLookup?: AiLookupParams;
  source: ResultsSource;
  /** The scanned code (source "barcode"), passed on to Results so the history item keeps it. */
  barcode?: string;
}

/**
 * Results opens in one of two ways:
 * - a check from this app (Portion, recipe details, a history item saved since the rebuild):
 *   `grams` plus `foodId` (a table row) or `modelEstimate` (a model or label reading);
 * - a history item saved before the rebuild (before 2026-10-13): `nutritionData` and `weight`, the
 *   only numbers those items carry. They always come with `historyId` (already saved).
 */
export interface ResultsParams {
  source: ResultsSource;
  /**
   * Grams. Required for items saved before the rebuild (their only amount); the check flow passes
   * the same value as `grams`.
   */
  weight: number;
  /** Items saved before the rebuild: the stored analysis, recomputed through the same verdict functions. */
  nutritionData?: NutritionData | null;
  /** Name to show when the table has no row (stored history name, recipe or label name). */
  foodName?: string;
  /** The same name in Gujarati script, when the table has no row and the AI gave one (typed "Ask AI"). */
  foodNameGu?: string | null;
  /** Search-history id: the item is already saved. */
  historyId?: string;
  /** Food-table id of the confirmed dish; null for an unverified model estimate or a label. */
  foodId?: string | null;
  /** Grams chosen on the Portion screen (or one recipe serving). */
  grams?: number;
  /** Present only when `foodId` is null. */
  modelEstimate?: ModelEstimate;
  /** The photo the check started from, saved with the history item. */
  photoUri?: string;
  barcode?: string;
  /** A fresh typed "Ask AI" answer (D-061): its sources and Google's search chip, shown but never stored. */
  webSources?: WebSource[];
  searchSuggestionHtml?: string;
}

/** Props for a screen registered in the stack. */
export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;
