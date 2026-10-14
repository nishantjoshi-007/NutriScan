/** Shape of eval/results/<timestamp>.json, shared by run.ts (writer) and score.ts (reader). */
import type { NutritionData } from "../src/types/nutrition";
import type { WeightEstimate } from "../src/types/services";
import type { Recognition } from "../src/services/recognitionService";
import type { ResolvedItem } from "./manifest";

/**
 * weight:          estimateWeightFromImage(photo) → grams (the removed WeightInput screen's estimate; kept as a baseline)
 * photo:           analyzeFood(photo, true weighed grams) (user typed the scale weight)
 * photo_estimated: analyzeFood(photo, the model's own weight estimate) (user accepted the estimate)
 * text:            analyzeFoodFromText(dish name, true grams, "g") (TextSearch screen)
 * recognize:       recognizeDish({ photoUri }) (v2: candidates from the food table + portion guess)
 * recognize_text:  recognizeDish({ text: dish name }) (v2 typed dish)
 * barcode_estimate: labelEstimateService.fillGaps(label with hidden keys) (D-060; packaged items only)
 */
export type Flow =
  "weight" | "photo" | "photo_estimated" | "text" | "recognize" | "recognize_text" | "barcode_estimate";
export const NUTRITION_FLOWS: readonly Flow[] = ["photo", "photo_estimated", "text"];
export const RECOGNITION_FLOWS: readonly Flow[] = ["recognize", "recognize_text"];
export const BARCODE_FLOWS: readonly Flow[] = ["barcode_estimate"];

/** One HTTP attempt as seen by the fetch wrapper. No prompt text, no image, no key. */
export interface CallMeta {
  model: string | null;
  promptSha256: string | null;
  httpStatus: number | null;
}

export interface RecordError {
  kind: string;
  detail: string | null;
  status: number | null;
}

export interface EvalRecord {
  itemId: string;
  flow: Flow;
  /** Photo file name for photo flows, null for text. */
  photo: string | null;
  photoSha256: string | null;
  /** 1-based repeat index (--runs). */
  run: number;
  /** Grams sent to the service, null for the weight flow. */
  requestedWeightG: number | null;
  durationMs: number;
  calls: CallMeta[];
  nutrition: NutritionData | null;
  weightEstimate: WeightEstimate | null;
  /** Recognition flows only (absent in results written before slice 5). */
  recognition?: Recognition | null;
  /** barcode_estimate only: the keys asked for, the service status and the amounts estimated (per 100 g). */
  labelEstimate?: { requestedKeys: string[]; status: string; estimated: Record<string, number | null> } | null;
  error: RecordError | null;
  /** Set when the flow could not run (missing photo, failed weight estimate). */
  skipped: string | null;
}

export interface EvalRun {
  formatVersion: 1;
  runId: string;
  mode: "live" | "dry-run";
  startedAt: string;
  finishedAt: string;
  model: string;
  /** Legacy flows' temperature; the recognize flows send none (model default). */
  temperature: number;
  /** thinkingLevel sent by the recognize flows (absent in results written before slice 5). */
  thinkingLevel?: string;
  lang: "en" | "gu";
  options: {
    limit: number | null;
    textOnly: boolean;
    recognizeOnly?: boolean;
    barcodeOnly?: boolean;
    runs: number;
    concurrency: number;
  };
  manifestSha256: string;
  /** Snapshot of the manifest items used, so a report can be re-scored after the manifest changes. */
  items: ResolvedItem[];
  records: EvalRecord[];
}
