/**
 * What the eval keeps of a typed lookup (`nutritionLookupService.lookupNutrition`). Pure, so the
 * "no URL, no search-suggestion HTML" rule is unit-tested: Google's grounding terms forbid storing
 * either (https://ai.google.dev/gemini-api/docs/terms#grounding-with-google-search), so a record
 * holds the number of sources and their titles, nothing else of the search.
 */
import type { NutritionLookup } from "../src/services/nutritionLookupService";
import type { LookupRecord } from "./types";

/** A source title that is itself a link is counted but not kept. */
const LOOKS_LIKE_URL = /^[a-z][a-z0-9+.-]*:\/\//i;

export function toLookupRecord(lookup: NutritionLookup): LookupRecord {
  return {
    dishNameEn: lookup.dishNameEn,
    basis: lookup.basis,
    sourceCount: lookup.sources.length,
    sourceTitles: lookup.sources.map((s) => s.title.trim()).filter((t) => t && !LOOKS_LIKE_URL.test(t)),
    preselectedState: lookup.preselected === null ? null : (lookup.estimates[lookup.preselected]?.state ?? null),
    // Field by field: an estimate also carries the dish name, ingredients and basis, which are not scored.
    estimates: lookup.estimates.flatMap((e) =>
      e.state ? [{ state: e.state, per100g: { ...e.per100g }, portionGrams: e.portionGrams ?? null }] : []
    ),
  };
}
