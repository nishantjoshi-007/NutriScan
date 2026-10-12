/**
 * Normalise a food name for cache keys and "same food" matching:
 * "Apple 100g", "apple 150 grams" and "APPLE" all become "apple".
 * Shared by imageGenerationService and searchHistoryService.
 */
export function normalizeFoodName(foodName: string): string {
  return foodName
    .toLowerCase()
    .trim()
    .replace(/\d+\s*(g|gm|grams?|kg|ml|l|oz|cups?|tbsp|tsp|pieces?|slices?)\b/gi, "")
    .replace(/\d+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
