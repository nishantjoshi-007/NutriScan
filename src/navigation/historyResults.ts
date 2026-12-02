import type { ResultsParams } from "../types/navigation";
import type { SearchHistoryItem } from "../types/searchHistory";

/**
 * Results params for a saved check, shared by Home's recent rows and the History screen so both
 * open an item the same way.
 * - Items saved since the rebuild carry `analysis`: Results recomputes from the food table or the
 *   stored estimate.
 * - Older items carry the whole analysis in `nutritionData`; Results maps it through the same
 *   verdict functions.
 */
export function historyResultsParams(item: SearchHistoryItem): ResultsParams {
  const a = item.analysis;
  if (a) {
    return {
      source: a.source,
      weight: a.grams,
      grams: a.grams,
      foodId: a.foodId,
      modelEstimate: a.modelEstimate,
      barcode: a.barcode,
      photoUri: item.imageUri || undefined,
      foodName: item.foodName,
      foodNameGu: a.dishNameGu,
      historyId: item.id,
    };
  }
  return {
    source: "history",
    weight: item.weight,
    nutritionData: { ...item.nutritionData, food: item.foodName, calories: item.calories, weight: item.weight },
    foodName: item.foodName,
    historyId: item.id,
  };
}
