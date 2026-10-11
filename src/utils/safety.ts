/**
 * Safety classification helpers. The one rule that matters (CLAUDE.md "Medical safety rules"):
 * missing or malformed data is `unknown`, never `safe`, never `low`, never a good score.
 *
 * Screens must render `unknown` as a visible neutral state (grey, icon, "Not assessed")
 * and must never pair a colour with nothing else; every status has an icon and a label key.
 */
import type { NutritionData } from "../types/nutrition";

export type SafetyFlag = "safe" | "caution" | "avoid";
export type SafetyStatus = SafetyFlag | "unknown";

export type NutrientLevel = "low" | "moderate" | "high";
export type LevelStatus = NutrientLevel | "unknown";

export type AcidLoad = NutrientLevel;
export type AcidLoadStatus = LevelStatus;

/** Ionicons names, typed loosely so the module does not import the icon set. */
export interface StatusPresentation {
  /** Foreground / icon / text colour. */
  color: string;
  /** Tinted background for pills and cards. */
  bgColor: string;
  /** Ionicons glyph name. */
  icon: string;
  /** i18n key for the human label. */
  labelKey: string;
}

export const SAFETY_PRESENTATION: Record<SafetyStatus, StatusPresentation> = {
  safe: { color: "#22C55E", bgColor: "#DCFCE7", icon: "checkmark-circle", labelKey: "safety.safe" },
  caution: { color: "#F59E0B", bgColor: "#FEF3C7", icon: "warning", labelKey: "safety.caution" },
  avoid: { color: "#EF4444", bgColor: "#FEE2E2", icon: "close-circle", labelKey: "safety.avoid" },
  unknown: { color: "#6B7280", bgColor: "#F3F4F6", icon: "help-circle", labelKey: "safety.unknown" },
};

export const LEVEL_PRESENTATION: Record<LevelStatus, StatusPresentation> = {
  low: { color: "#22C55E", bgColor: "#DCFCE7", icon: "arrow-down-circle", labelKey: "safety.level.low" },
  moderate: { color: "#F59E0B", bgColor: "#FEF3C7", icon: "remove-circle", labelKey: "safety.level.moderate" },
  high: { color: "#EF4444", bgColor: "#FEE2E2", icon: "arrow-up-circle", labelKey: "safety.level.high" },
  unknown: { color: "#6B7280", bgColor: "#F3F4F6", icon: "help-circle", labelKey: "safety.level.unknown" },
};

/**
 * Normalise whatever the model (or old stored data) put in `overallSafetyFlag`.
 * Accepts the documented values plus the loose synonyms older code tolerated.
 */
export function normalizeSafetyFlag(value: unknown): SafetyStatus {
  if (typeof value !== "string") return "unknown";
  const v = value.trim().toLowerCase();
  if (v === "safe") return "safe";
  if (v === "caution" || v === "moderate" || v === "limit") return "caution";
  if (v === "avoid" || v === "high" || v === "unsafe") return "avoid";
  return "unknown";
}

/** Normalise a low | moderate | high level. Anything else is unknown. */
export function normalizeLevel(value: unknown): LevelStatus {
  if (typeof value !== "string") return "unknown";
  const v = value.trim().toLowerCase();
  if (v === "low") return "low";
  if (v === "moderate" || v === "medium") return "moderate";
  if (v === "high") return "high";
  return "unknown";
}

/**
 * Overall renal safety for a nutrition result. Only `overallSafetyFlag` counts; the legacy
 * `suitableForKidneyDisease` boolean is not a substitute and is deliberately ignored.
 */
export function overallSafety(renalDiet: Partial<NutritionData["renalDiet"]> | null | undefined): SafetyStatus {
  if (!renalDiet) return "unknown";
  return normalizeSafetyFlag(renalDiet.overallSafetyFlag);
}

/** Per-nutrient level from a renalDiet block. */
export function nutrientLevel(
  renalDiet: Partial<NutritionData["renalDiet"]> | null | undefined,
  key: "potassiumLevel" | "phosphorusLevel" | "sodiumLevel" | "proteinLevel"
): LevelStatus {
  if (!renalDiet) return "unknown";
  return normalizeLevel(renalDiet[key]);
}

/** Dietary acid load from kidneySpecificInfo. */
export function acidLoad(renalDiet: Partial<NutritionData["renalDiet"]> | null | undefined): AcidLoadStatus {
  return normalizeLevel(renalDiet?.kidneySpecificInfo?.acidLoad);
}

export const ACID_LOAD_LABEL_KEYS: Record<AcidLoadStatus, string> = {
  low: "safety.acidLoad.low",
  moderate: "safety.acidLoad.moderate",
  high: "safety.acidLoad.high",
  unknown: "safety.acidLoad.unknown",
};

/**
 * Confidence as a whole-number percent, or null when it was never scored.
 * Accepts 0–1 (model output). Values outside that range are treated as unscored.
 */
export function confidencePercent(confidence: number | null | undefined): number | null {
  if (typeof confidence !== "number" || !Number.isFinite(confidence)) return null;
  if (confidence <= 0 || confidence > 1) return null;
  return Math.round(confidence * 100);
}

/** Fluid content percentage, or null when missing or out of range. */
export function fluidContentPercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return Math.round(value);
}

/** Kidney-friendly score 1–10, or null when missing or out of range. Never defaults. */
export function kidneyScore(score: number | null | undefined): number | null {
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  if (score < 1 || score > 10) return null;
  return Math.round(score);
}

/** Dialysis friendliness as a tri-state so a missing value is not shown as "not friendly". */
export function dialysisFriendly(renalDiet: Partial<NutritionData["renalDiet"]> | null | undefined): boolean | null {
  const v = renalDiet?.kidneySpecificInfo?.isDialysisFriendly;
  return typeof v === "boolean" ? v : null;
}
