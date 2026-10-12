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

    baseUrl: GEMINI_BASE_URL,

    /** Text + vision model for nutrition, weight estimation and recipes. */
    model: "gemini-3.5-flash-lite",
    /** Image generation model for food / recipe thumbnails. */
    imageModel: "gemini-3.1-flash-lite-image",

    /** Lower = more consistent numbers. */
    temperature: 0.4,
    /** Per-request timeouts. Image requests are slower. */
    timeoutMs: 45_000,
    imageTimeoutMs: 60_000,
    /** Retries on 429 / 5xx / network failures (total attempts = retries + 1). */
    maxRetries: 2,

    generateContentUrl(model: string): string {
      return `${GEMINI_BASE_URL}/models/${model}:generateContent`;
    },
  },

  app: {
    // Image quality for camera (0.1 to 1.0)
    imageQuality: 0.8,
    // Maximum weight allowed (in grams)
    maxWeight: 5000,
  },

  // Legacy colour set; superseded by the Phase 6 token file. Do not add to it.
  colors: {
    primary: "#4CAF50",
    secondary: "#45B7D1",
    error: "#FF6B6B",
    warning: "#FFA726",
    success: "#66BB6A",
    background: "#f8f9fa",
    white: "#ffffff",
    text: "#333333",
    textSecondary: "#666666",
  },
};

export default config;
