import { useCallback, useEffect, useState } from "react";
import foodTableService, { type SearchCandidate } from "../services/foodTableService";
import { logger } from "../utils/logger";

/** Wait this long after the last keystroke before searching the food table. */
export const SEARCH_DEBOUNCE_MS = 250;

/** The answer for one query; a failed search is `failed`, never "no matches". */
export interface FoodSearchResult {
  query: string;
  hits: SearchCandidate[];
  failed: boolean;
}

export interface FoodSearchOptions {
  lang: "en" | "gu";
  limit: number;
  /** False pauses searching (the field is hidden or a food is already picked). */
  enabled?: boolean;
}

/**
 * Search-as-you-type over the local food table (works offline): debounced, and a late answer for an
 * older query never lands. `latest` is the last answer, which may be for an older query; compare
 * `latest.query` with the trimmed text to tell a settled search from one still running.
 */
export function useFoodSearch(
  text: string,
  { lang, limit, enabled = true }: FoodSearchOptions
): { latest: FoodSearchResult | null; retry: () => void; reset: () => void } {
  const query = text.trim();
  const [latest, setLatest] = useState<FoodSearchResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || !query) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const hits = await foodTableService.search(query, { lang, limit });
        if (!cancelled) setLatest({ query, hits, failed: false });
      } catch (error) {
        logger.warn("Food table search failed", error instanceof Error ? error.message : "unknown");
        if (!cancelled) setLatest({ query, hits: [], failed: true });
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `attempt` re-runs a failed search.
  }, [enabled, query, lang, limit, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const reset = useCallback(() => setLatest(null), []);
  return { latest, retry, reset };
}
