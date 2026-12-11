// Configuration for NutriScan.
//
// Model names are pinned on purpose (decisions D-023, D-024): "-latest" aliases can change with
// two weeks' notice, and a health app should not silently switch models. Imagen was shut down by
// Google; images come from the Gemini image model via generateContent.

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export const config = {
  gemini: {
    // Read at build time by Expo; shipped inside the bundle (see CLAUDE.md "Environment").
    apiKey: process.env.EXPO_PUBLIC_GEMINI_API,

    /** Text + vision model for nutrition, weight estimation and recipes. */
    model: "gemini-3.5-flash-lite",
    /** Image generation model for food / recipe thumbnails. */
    imageModel: "gemini-3.1-flash-lite-image",

    /**
     * Legacy calls only (analyzeFood, analyzeFoodFromText, estimateWeightFromImage, recipes): kept so
     * the Phase 8 baseline stays comparable. The v2 calls (recognitionService, explanationService) send
     * no temperature at all, i.e. the Gemini 3 default of 1.0 that Google recommends keeping (lower
     * values "may lead to unexpected behavior, such as looping"; D-039,
     * https://ai.google.dev/gemini-api/docs/gemini-3).
     */
    temperature: 0.4,
    /**
     * Thinking depth for the v2 calls, sent explicitly (D-039). `minimal` is already the default on
     * 3.5 Flash-Lite and the cheapest level; thinking cannot be fully disabled on Flash-Lite and its
     * tokens bill as output (https://ai.google.dev/gemini-api/docs/generate-content/thinking).
     */
    thinkingLevel: "minimal" as const,
    /**
     * Typed "Ask AI" lookup with Google Search (D-061). `low` rather than `minimal`: the model has to
     * choose its searches and read the results, and the user is waiting on one answer. The search
     * runs server-side inside the call, so it gets its own, single-retry budget.
     */
    lookupThinkingLevel: "low" as const,
    lookupTimeoutMs: 40_000,
    lookupMaxRetries: 1,
    /** The lookup's second call (extraction, or the estimate from memory): short, so the two waits stay bounded. */
    lookupExtractTimeoutMs: 25_000,
    /** Shorter timeout for the optional explanation text: it is never worth a long wait. */
    explanationTimeoutMs: 20_000,
    /** Barcode gap estimate (D-060): the label numbers are already on screen, so it is not worth a long wait either. */
    labelEstimateTimeoutMs: 20_000,
    /** The web search for a scanned product's own nutrition facts (D-062): optional, so a short wait and no retry. */
    labelSearchTimeoutMs: 20_000,
    /** Per-request timeouts. Image requests are slower. */
    timeoutMs: 45_000,
    imageTimeoutMs: 60_000,
    /** Retries on 429 / 5xx / network failures (total attempts = retries + 1). */
    maxRetries: 2,

    generateContentUrl(model: string): string {
      return `${GEMINI_BASE_URL}/models/${model}:generateContent`;
    },
  },

  /**
   * USDA FoodData Central, Branded Foods by barcode (src/services/fdcBrandedService.ts). The free
   * api.data.gov key is read at build time and shipped inside the bundle like the Gemini key; it only
   * reads public data and is rate limited per hour. Unset, the USDA layer is skipped.
   */
  fdc: {
    apiKey: process.env.EXPO_PUBLIC_DATA_GOV_API,
    searchUrl: "https://api.nal.usda.gov/fdc/v1/foods/search",
    /** The request's own limit: what a scan waits when Open Food Facts has nothing and USDA is the only hope. */
    timeoutMs: 8_000,
    /**
     * Once Open Food Facts has answered with a product, USDA gets this much longer and is then
     * cancelled, so the second source delays a result by 3 s at most (live answers took 0.2 to 0.9 s).
     */
    graceMs: 3_000,
  },

  app: {
    // Image quality for camera (0.1 to 1.0)
    imageQuality: 0.8,
    // Maximum weight allowed (in grams)
    maxWeight: 5000,
    /**
     * Photos sent to the model are downscaled to this long edge and re-encoded as JPEG
     * (src/services/photoPipeline.ts). Gemini 3 bills a fixed 1,120 tokens per image at the default
     * media resolution whatever its pixel size, so this saves upload bandwidth and time, not tokens
     * (docs/research/ai-model.md §1).
     */
    photoMaxEdge: 1536,
    photoCompress: 0.7,
  },
};

export default config;
