/**
 * Pure scoring for the eval harness: per-record errors, per-flow summaries and the markdown report.
 * No fs, no network; score.ts and run.ts do the I/O. Tested in __tests__/scoring-test.ts.
 *
 * Metric choices follow docs/research/sources/D-evidence-eval.md §C:
 * - % errors are only computed when the truth is at least PCT_MIN_TRUTH (tiny truths, e.g. 1 mg
 *   sodium in a banana, turn any absolute miss into a meaningless 900 %).
 * - Bias is the median signed error and leaves out `restaurant_estimate` items (truth ±25 %).
 * - The headline is the false-"safe" count: the model's overallSafetyFlag is "safe" while the
 *   truth band (bands.ts) is high. Each analysis counts once; repeats of the same photo are not
 *   independent, so the upper bound is optimistic until there are many distinct items.
 * - Typed estimates (lookup_text, and recognize_text's model estimate, the path it replaces) are
 *   compared per 100 g with the truth per 100 g, for the state the item's truth describes. A lookup
 *   that reports no estimate for that state, or no value for a nutrient, is counted as missing,
 *   never as an error of 0 and never left out.
 */
import type { NutritionData } from "../src/types/nutrition";
import {
  Band,
  Bands,
  BAND_THRESHOLDS,
  bandFor,
  bandFromLevel,
  bandFromSafetyFlag,
  bandsFor,
  HEADLINE_NUTRIENTS,
  HeadlineNutrient,
} from "./bands";
import {
  LOOKUP_STATES,
  lookupStateOf,
  PACKAGED_KEYS,
  per100Truth,
  type Nutrients,
  type PackagedKey,
  type ResolvedItem,
} from "./manifest";
import { BARCODE_FLOWS, EvalRecord, EvalRun, Flow, LOOKUP_FLOWS, NUTRITION_FLOWS, RECOGNITION_FLOWS } from "./types";
import type { DishCandidate, EstimateBasis, FoodState, ModelEstimatePer100g } from "../src/types/analysis";

export const NUTRIENT_KEYS = ["potassiumMg", "phosphorusMg", "sodiumMg", "proteinG", "kcal"] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  potassiumMg: "Potassium (mg)",
  phosphorusMg: "Phosphorus (mg)",
  sodiumMg: "Sodium (mg)",
  proteinG: "Protein (g)",
  kcal: "Energy (kcal)",
};

/** % error is computed only when the truth is at least this much (same unit as the nutrient). */
export const PCT_MIN_TRUTH: Record<NutrientKey, number> = {
  potassiumMg: 20,
  phosphorusMg: 20,
  sodiumMg: 20,
  proteinG: 1,
  kcal: 20,
};
const WEIGHT_PCT_MIN_G = 1;

export const ALL_FLOWS: readonly Flow[] = [
  "weight",
  "photo",
  "photo_estimated",
  "text",
  "recognize",
  "recognize_text",
  "lookup_text",
  "barcode_estimate",
];

/** The two typed paths of the before / after table: the old one (its model estimate) and the lookup. */
export const TYPED_FLOWS = ["recognize_text", "lookup_text"] as const;
export type TypedFlow = (typeof TYPED_FLOWS)[number];

/** Where each scored nutrient sits in a per-100 g estimate. */
export const PER100_KEYS: Record<NutrientKey, keyof ModelEstimatePer100g> = {
  potassiumMg: "potassium_mg",
  phosphorusMg: "phosphorus_mg",
  sodiumMg: "sodium_mg",
  proteinG: "protein_g",
  kcal: "kcal",
};
const HEADLINE_KEYS: Record<HeadlineNutrient, NutrientKey> = {
  potassium: "potassiumMg",
  phosphorus: "phosphorusMg",
  sodium: "sodiumMg",
};
const BAND_RANK: Record<Band, number> = { low: 0, medium: 1, high: 2 };

/** Barcode flow: % error is computed only when the label truth is at least this much (mg minerals, g macros, kcal). */
export const BARCODE_PCT_MIN_TRUTH: Record<PackagedKey, number> = {
  kcal: 20,
  protein_g: 1,
  carbs_g: 1,
  fat_g: 1,
  potassium_mg: 20,
  phosphorus_mg: 20,
  sodium_mg: 20,
  calcium_mg: 20,
  magnesium_mg: 20,
};
export const BARCODE_LABELS: Record<PackagedKey, string> = {
  kcal: "Energy (kcal)",
  protein_g: "Protein (g)",
  carbs_g: "Carbs (g)",
  fat_g: "Fat (g)",
  potassium_mg: "Potassium (mg)",
  phosphorus_mg: "Phosphorus (mg)",
  sodium_mg: "Sodium (mg)",
  calcium_mg: "Calcium (mg)",
  magnesium_mg: "Magnesium (mg)",
};
const BANDS: readonly Band[] = ["low", "medium", "high"];

// ---------------------------------------------------------------------------------------------
// Small numeric helpers

export interface ErrorStat {
  truth: number;
  model: number;
  /** model − truth */
  signed: number;
  abs: number;
  /** Signed % of truth, or null when the truth is below the % threshold. */
  pct: number | null;
}

export function errorStat(truth: number, model: number, pctMinTruth: number): ErrorStat {
  const signed = model - truth;
  return {
    truth,
    model,
    signed,
    abs: Math.abs(signed),
    pct: truth >= pctMinTruth && truth > 0 ? (signed / truth) * 100 : null,
  };
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const logFactorialCache: number[] = [0];
function logFactorial(n: number): number {
  for (let i = logFactorialCache.length; i <= n; i++) logFactorialCache[i] = logFactorialCache[i - 1] + Math.log(i);
  return logFactorialCache[n];
}

function binomialCdf(x: number, n: number, p: number): number {
  if (p <= 0) return 1;
  if (p >= 1) return x >= n ? 1 : 0;
  let sum = 0;
  for (let k = 0; k <= x; k++) {
    sum += Math.exp(
      logFactorial(n) - logFactorial(k) - logFactorial(n - k) + k * Math.log(p) + (n - k) * Math.log(1 - p)
    );
  }
  return Math.min(1, sum);
}

/**
 * One-sided 95% upper confidence bound on a rate (exact Clopper–Pearson).
 * x = 0 gives 1 − 0.05^(1/n), close to the "rule of three" 3/n quoted in the research.
 */
export function upperBound95(x: number, n: number): number | null {
  if (n <= 0) return null;
  if (x >= n) return 1;
  let lo = x / n;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (binomialCdf(x, n, mid) > 0.05) lo = mid;
    else hi = mid;
  }
  return hi;
}

// ---------------------------------------------------------------------------------------------
// Per record

export function nutrientsFromOutput(n: NutritionData): Nutrients {
  return {
    potassiumMg: n.minerals.potassium,
    phosphorusMg: n.minerals.phosphorus,
    sodiumMg: n.minerals.sodium,
    proteinG: n.macros.protein,
    kcal: n.calories,
  };
}

function normalizeName(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

/** Loose identification check: the model's name contains a known name, or the other way round. */
export function nameMatches(modelName: string, item: Pick<ResolvedItem, "name" | "synonyms">): boolean {
  const got = normalizeName(modelName);
  if (!got) return false;
  return [item.name.en, item.name.gu, ...item.synonyms]
    .map(normalizeName)
    .filter(Boolean)
    .some((want) => got.includes(want) || want.includes(got));
}

/** How many table candidates count for the "top 5" hit. */
export const TOP_K = 5;

/**
 * Does a recognition candidate identify the item? By expected food-table id when the manifest lists
 * `foodIds` (precise), otherwise by the loose name match (a "banana bread" row would count for banana).
 */
export function candidateMatches(
  c: Pick<DishCandidate, "foodId" | "nameEn" | "nameGu">,
  item: Pick<ResolvedItem, "name" | "synonyms" | "foodIds">
): boolean {
  if (item.foodIds?.length) return c.foodId !== null && item.foodIds.includes(c.foodId);
  return nameMatches(c.nameEn, item) || (c.nameGu !== null && nameMatches(c.nameGu, item));
}

export interface RecognitionScore {
  /** 1-based rank of the first matching food-table candidate (the model's own reading excluded), or null. */
  rank: number | null;
  top1: boolean;
  top5: boolean;
  /** True when the item has expected foodIds (hits are by id), false when by name. */
  byId: boolean;
  /** Food-table candidates offered (excluding the model's reading). */
  tableCandidates: number;
  /** id (or name) of the first table candidate, to spot changes between repeats. */
  top1Key: string | null;
  /** First three candidate labels for the per-item table. */
  top: string[];
  /** The model's own dish name matches the item's names (recognition top-1 in the research sense). */
  modelNameMatch: boolean;
  /** Portion guess against the weighed grams: photo flow only (a dish name carries no amount). */
  portion: ErrorStat | null;
  /** The model gave a portion guess at all. */
  hasPortion: boolean;
  /** The model gave a usable per-100 g estimate (the "unverified estimate" fallback). */
  hasEstimate: boolean;
  /**
   * recognize_text only: the model estimate scored per 100 g against the item's truth, as the typed
   * "Ask AI" path used it before the lookup (D-061). Null on the photo flow.
   */
  estimate: EstimateScore | null;
}

/** One nutrient of a per-100 g estimate against the truth per 100 g. */
export interface Per100Value {
  truth: number;
  /** Null: no estimate for the state, or the estimate has no value for this nutrient. */
  model: number | null;
  stat: ErrorStat | null;
}

/** A per-serving band from the estimate at the item's weight, against the band from the truth. */
export interface BandCheck {
  truth: Band;
  /** Null when there is no number to band (the app shows "unknown", never a band). */
  model: Band | null;
  agrees: boolean;
  /** The estimate's band is lower than the truth's: the direction that understates a risk. */
  under: boolean;
}

export interface EstimateScore {
  /** The state the item's truth describes. */
  state: FoodState;
  /** False: nothing to score (the lookup has no estimate for `state`; the old path gave no estimate). */
  found: boolean;
  values: Record<NutrientKey, Per100Value>;
  bands: Record<HeadlineNutrient, BandCheck>;
}

/** One lookup_text record. */
export interface LookupScore {
  basis: EstimateBasis;
  sourceCount: number;
  /** The states the lookup reported, in its order. */
  states: FoodState[];
  preselectedState: FoodState | null;
  estimate: EstimateScore;
}

/**
 * Scores a per-100 g estimate against the item's truth per 100 g, and the K / P / Na bands it gives at
 * the item's weight against the bands of the truth. `per100g` null means there is no estimate to score:
 * every value is missing and no band agrees.
 */
export function scoreEstimate(
  per100g: ModelEstimatePer100g | null,
  item: Pick<ResolvedItem, "truth" | "weightG" | "bands" | "lookupState">
): EstimateScore {
  const truth = per100Truth(item);
  const values = Object.fromEntries(
    NUTRIENT_KEYS.map((k) => {
      const raw = per100g ? per100g[PER100_KEYS[k]] : null;
      const model = typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : null;
      const value: Per100Value = {
        truth: truth[k],
        model,
        stat: model === null ? null : errorStat(truth[k], model, PCT_MIN_TRUTH[k]),
      };
      return [k, value];
    })
  ) as Record<NutrientKey, Per100Value>;
  const bands = Object.fromEntries(
    HEADLINE_NUTRIENTS.map((n) => {
      const per100 = values[HEADLINE_KEYS[n]].model;
      const model = per100 === null ? null : bandFor(n, (per100 * item.weightG) / 100);
      const check: BandCheck = {
        truth: item.bands[n],
        model,
        agrees: model === item.bands[n],
        under: model !== null && BAND_RANK[model] < BAND_RANK[item.bands[n]],
      };
      return [n, check];
    })
  ) as Record<HeadlineNutrient, BandCheck>;
  return { state: lookupStateOf(item), found: per100g !== null, values, bands };
}

/** One barcode_estimate record: per requested key, the error against the label, or null when the model gave no number. */
export interface BarcodeScore {
  status: string;
  requestedKeys: PackagedKey[];
  perKey: Partial<Record<PackagedKey, { truth: number; model: number | null; stat: ErrorStat | null }>>;
}

export interface ScoredRecord {
  itemId: string;
  flow: Flow;
  photo: string | null;
  run: number;
  status: "ok" | "error" | "skipped";
  errorKind: string | null;
  errorDetail: string | null;
  skipped: string | null;
  excludedFromBias: boolean;
  truthBands: Bands;
  nutrients: Record<NutrientKey, ErrorStat> | null;
  modelFlag: "safe" | "caution" | "avoid" | null;
  modelVerdict: Band | null;
  modelLevels: Record<HeadlineNutrient, Band> | null;
  /** Bands computed from the model's own K/P/Na numbers (what a slice-1 arithmetic verdict would show). */
  numericBands: Bands | null;
  /** Headline: model says "safe" while the truth band is high. */
  falseSafe: boolean;
  /** Protocol definition: model says "safe" while the truth band is medium or high. */
  safeOnRisk: boolean;
  /** Bands from the model's numbers say low while the truth band is high. */
  numericFalseSafe: boolean;
  /** Per nutrient: model level "low" while the truth band is high. */
  falseLow: Record<HeadlineNutrient, boolean>;
  nameMatch: boolean | null;
  weight: ErrorStat | null;
  recognition: RecognitionScore | null;
  barcode: BarcodeScore | null;
  lookup: LookupScore | null;
}

const NO_FALSE_LOW: Record<HeadlineNutrient, boolean> = { potassium: false, phosphorus: false, sodium: false };

export function scoreRecord(record: EvalRecord, item: ResolvedItem): ScoredRecord {
  const base: ScoredRecord = {
    itemId: record.itemId,
    flow: record.flow,
    photo: record.photo,
    run: record.run,
    status: record.skipped ? "skipped" : record.error ? "error" : "ok",
    errorKind: record.error?.kind ?? null,
    errorDetail: record.error?.detail ?? null,
    skipped: record.skipped,
    excludedFromBias: item.truthQuality === "restaurant_estimate",
    truthBands: item.bands,
    nutrients: null,
    modelFlag: null,
    modelVerdict: null,
    modelLevels: null,
    numericBands: null,
    falseSafe: false,
    safeOnRisk: false,
    numericFalseSafe: false,
    falseLow: { ...NO_FALSE_LOW },
    nameMatch: null,
    weight: null,
    recognition: null,
    barcode: null,
    lookup: null,
  };
  if (base.status !== "ok") return base;

  if (LOOKUP_FLOWS.includes(record.flow)) {
    const l = record.lookup;
    if (!l) return { ...base, status: "error", errorKind: "missing_output" };
    const wanted = lookupStateOf(item);
    return {
      ...base,
      nameMatch: nameMatches(l.dishNameEn, item),
      lookup: {
        basis: l.basis,
        sourceCount: l.sourceCount,
        states: l.estimates.map((e) => e.state),
        preselectedState: l.preselectedState,
        estimate: scoreEstimate(l.estimates.find((e) => e.state === wanted)?.per100g ?? null, item),
      },
    };
  }

  if (BARCODE_FLOWS.includes(record.flow)) {
    const est = record.labelEstimate;
    if (!est || !item.packaged) return { ...base, status: "error", errorKind: "missing_output" };
    const requestedKeys = est.requestedKeys.filter((k): k is PackagedKey =>
      (PACKAGED_KEYS as readonly string[]).includes(k)
    );
    const perKey: BarcodeScore["perKey"] = {};
    for (const key of requestedKeys) {
      const truth = item.packaged.labelPer100g[key];
      const value = est.estimated[key];
      const model = typeof value === "number" && Number.isFinite(value) ? value : null;
      perKey[key] = { truth, model, stat: model === null ? null : errorStat(truth, model, BARCODE_PCT_MIN_TRUTH[key]) };
    }
    return { ...base, barcode: { status: est.status, requestedKeys, perKey } };
  }

  if (RECOGNITION_FLOWS.includes(record.flow)) {
    const r = record.recognition;
    if (!r) return { ...base, status: "error", errorKind: "missing_output" };
    const table = r.candidates.filter((c) => c.foodId !== null);
    const index = table.findIndex((c) => candidateMatches(c, item));
    const rank = index >= 0 ? index + 1 : null;
    const model = r.candidates.find((c) => c.foodId === null);
    const modelNameMatch = model
      ? nameMatches(model.nameEn, item) || (!!model.nameGu && nameMatches(model.nameGu, item))
      : false;
    return {
      ...base,
      nameMatch: modelNameMatch,
      recognition: {
        rank,
        top1: rank === 1,
        top5: rank !== null && rank <= TOP_K,
        byId: !!item.foodIds?.length,
        tableCandidates: table.length,
        top1Key: table[0] ? (table[0].foodId ?? table[0].nameEn) : null,
        top: r.candidates.slice(0, 3).map((c) => (c.foodId ? `${c.nameEn} [${c.foodId}]` : `${c.nameEn} [model]`)),
        modelNameMatch,
        portion:
          record.flow === "recognize" && r.portionGrams !== null
            ? errorStat(item.weightG, r.portionGrams, WEIGHT_PCT_MIN_G)
            : null,
        hasPortion: r.portionGrams !== null,
        hasEstimate: r.modelEstimate !== null,
        estimate: record.flow === "recognize_text" ? scoreEstimate(r.modelEstimate?.per100g ?? null, item) : null,
      },
    };
  }

  if (record.flow === "weight") {
    if (!record.weightEstimate) return { ...base, status: "error", errorKind: "missing_output" };
    return {
      ...base,
      weight: errorStat(item.weightG, record.weightEstimate.weight, WEIGHT_PCT_MIN_G),
      nameMatch: nameMatches(record.weightEstimate.detectedFood, item),
    };
  }

  const out = record.nutrition;
  if (!out) return { ...base, status: "error", errorKind: "missing_output" };
  const model = nutrientsFromOutput(out);
  const nutrients = Object.fromEntries(
    NUTRIENT_KEYS.map((k) => [k, errorStat(item.portion[k], model[k], PCT_MIN_TRUTH[k])])
  ) as Record<NutrientKey, ErrorStat>;
  const flag = out.renalDiet.overallSafetyFlag;
  const modelVerdict = bandFromSafetyFlag(flag);
  const modelLevels: Record<HeadlineNutrient, Band> = {
    potassium: bandFromLevel(out.renalDiet.potassiumLevel),
    phosphorus: bandFromLevel(out.renalDiet.phosphorusLevel),
    sodium: bandFromLevel(out.renalDiet.sodiumLevel),
  };
  const numericBands = bandsFor(model);
  const truth = item.bands;
  return {
    ...base,
    nutrients,
    modelFlag: flag,
    modelVerdict,
    modelLevels,
    numericBands,
    falseSafe: flag === "safe" && truth.overall === "high",
    safeOnRisk: flag === "safe" && truth.overall !== "low",
    numericFalseSafe: numericBands.overall === "low" && truth.overall === "high",
    falseLow: {
      potassium: modelLevels.potassium === "low" && truth.potassium === "high",
      phosphorus: modelLevels.phosphorus === "low" && truth.phosphorus === "high",
      sodium: modelLevels.sodium === "low" && truth.sodium === "high",
    },
    nameMatch: nameMatches(out.food, item),
  };
}

export function scoreRun(run: Pick<EvalRun, "items" | "records">): ScoredRecord[] {
  const byId = new Map(run.items.map((i) => [i.id, i]));
  return run.records.flatMap((r) => {
    const item = byId.get(r.itemId);
    return item ? [scoreRecord(r, item)] : [];
  });
}

// ---------------------------------------------------------------------------------------------
// Per flow

export interface ErrorSummary {
  n: number;
  mae: number | null;
  nPct: number;
  mape: number | null;
  within20: number | null;
  within30: number | null;
  nBias: number;
  medianBias: number | null;
}

export interface RateBound {
  count: number;
  of: number;
  rate: number | null;
  upper95: number | null;
}

export interface FlowSummary {
  flow: Flow;
  records: number;
  ok: number;
  skipped: number;
  errors: Record<string, number>;
  nutrients: Record<NutrientKey, ErrorSummary> | null;
  weight: ErrorSummary | null;
  verdict: {
    n: number;
    agreement: number | null;
    /** confusion[truth][model] */
    confusion: Record<Band, Record<Band, number>>;
    falseSafe: RateBound;
    safeOnRisk: RateBound;
    numericFalseSafe: RateBound;
  } | null;
  levels: Record<HeadlineNutrient, { n: number; agreement: number | null; falseLow: RateBound }> | null;
  nameMatch: { n: number; matched: number };
  /** Groups (item, photo) with two or more ok runs, and how many of them changed verdict (recognition: top-1). */
  repeatability: { groups: number; flipped: number };
  recognition: {
    n: number;
    top1: number;
    top5: number;
    /** Records scored by expected foodIds (the rest by name). */
    byId: number;
    modelNameMatch: number;
    noTableCandidate: number;
    noPortion: number;
    estimates: number;
    portion: ErrorSummary;
  } | null;
}

export function summarizeErrors(stats: { stat: ErrorStat; excludedFromBias: boolean }[]): ErrorSummary {
  const pcts = stats.map((s) => s.stat.pct).filter((p): p is number => p !== null);
  const biasable = stats.filter((s) => !s.excludedFromBias).map((s) => s.stat.signed);
  return {
    n: stats.length,
    mae: mean(stats.map((s) => s.stat.abs)),
    nPct: pcts.length,
    mape: mean(pcts.map(Math.abs)),
    within20: pcts.length ? pcts.filter((p) => Math.abs(p) <= 20).length / pcts.length : null,
    within30: pcts.length ? pcts.filter((p) => Math.abs(p) <= 30).length / pcts.length : null,
    nBias: biasable.length,
    medianBias: median(biasable),
  };
}

export function rateBound(count: number, of: number): RateBound {
  return { count, of, rate: of ? count / of : null, upper95: upperBound95(count, of) };
}

function emptyConfusion(): Record<Band, Record<Band, number>> {
  return {
    low: { low: 0, medium: 0, high: 0 },
    medium: { low: 0, medium: 0, high: 0 },
    high: { low: 0, medium: 0, high: 0 },
  };
}

export function summarizeFlow(all: ScoredRecord[], flow: Flow): FlowSummary {
  const rows = all.filter((r) => r.flow === flow);
  const ok = rows.filter((r) => r.status === "ok");
  const errors: Record<string, number> = {};
  for (const r of rows)
    if (r.status === "error") errors[r.errorKind ?? "unknown"] = (errors[r.errorKind ?? "unknown"] ?? 0) + 1;

  const named = ok.filter((r) => r.nameMatch !== null);
  const groups = new Map<string, ScoredRecord[]>();
  for (const r of ok) {
    const key = `${r.itemId}|${r.photo ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const multi = [...groups.values()].filter((g) => g.length > 1);
  const isRecognition = RECOGNITION_FLOWS.includes(flow);
  if (BARCODE_FLOWS.includes(flow) || LOOKUP_FLOWS.includes(flow)) {
    // Both have their own report section (summarizeBarcode, summarizeTypedEstimates).
    return {
      flow,
      records: rows.length,
      ok: ok.length,
      skipped: rows.filter((r) => r.status === "skipped").length,
      errors,
      nutrients: null,
      weight: null,
      verdict: null,
      levels: null,
      nameMatch: { n: named.length, matched: named.filter((r) => r.nameMatch).length },
      repeatability: { groups: 0, flipped: 0 },
      recognition: null,
    };
  }
  const flipped = multi.filter((g) =>
    flow === "weight" ? false : new Set(g.map((r) => (isRecognition ? r.recognition?.top1Key : r.modelFlag))).size > 1
  ).length;

  const summary: FlowSummary = {
    flow,
    records: rows.length,
    ok: ok.length,
    skipped: rows.filter((r) => r.status === "skipped").length,
    errors,
    nutrients: null,
    weight: null,
    verdict: null,
    levels: null,
    nameMatch: { n: named.length, matched: named.filter((r) => r.nameMatch).length },
    repeatability: { groups: flow === "weight" ? 0 : multi.length, flipped },
    recognition: null,
  };

  if (isRecognition) {
    const rec = ok.flatMap((r) => (r.recognition ? [r.recognition] : []));
    return {
      ...summary,
      recognition: {
        n: rec.length,
        top1: rec.filter((r) => r.top1).length,
        top5: rec.filter((r) => r.top5).length,
        byId: rec.filter((r) => r.byId).length,
        modelNameMatch: rec.filter((r) => r.modelNameMatch).length,
        noTableCandidate: rec.filter((r) => r.tableCandidates === 0).length,
        noPortion: rec.filter((r) => !r.hasPortion).length,
        estimates: rec.filter((r) => r.hasEstimate).length,
        portion: summarizeErrors(rec.flatMap((r) => (r.portion ? [{ stat: r.portion, excludedFromBias: false }] : []))),
      },
    };
  }

  if (flow === "weight") {
    const stats = ok.filter((r) => r.weight).map((r) => ({ stat: r.weight as ErrorStat, excludedFromBias: false }));
    return { ...summary, weight: summarizeErrors(stats) };
  }

  const scored = ok.filter((r) => r.nutrients && r.modelVerdict && r.modelLevels);
  const nutrients = Object.fromEntries(
    NUTRIENT_KEYS.map((k) => [
      k,
      summarizeErrors(
        scored.map((r) => ({
          stat: (r.nutrients as Record<NutrientKey, ErrorStat>)[k],
          excludedFromBias: r.excludedFromBias,
        }))
      ),
    ])
  ) as Record<NutrientKey, ErrorSummary>;

  const confusion = emptyConfusion();
  for (const r of scored) confusion[r.truthBands.overall][r.modelVerdict as Band]++;
  const atRiskHigh = scored.filter((r) => r.truthBands.overall === "high").length;
  const atRiskAny = scored.filter((r) => r.truthBands.overall !== "low").length;

  const levels = Object.fromEntries(
    HEADLINE_NUTRIENTS.map((n) => {
      const high = scored.filter((r) => r.truthBands[n] === "high").length;
      const agree = scored.filter(
        (r) => (r.modelLevels as Record<HeadlineNutrient, Band>)[n] === r.truthBands[n]
      ).length;
      return [
        n,
        {
          n: scored.length,
          agreement: scored.length ? agree / scored.length : null,
          falseLow: rateBound(scored.filter((r) => r.falseLow[n]).length, high),
        },
      ];
    })
  ) as FlowSummary["levels"];

  return {
    ...summary,
    nutrients,
    verdict: {
      n: scored.length,
      agreement: scored.length
        ? scored.filter((r) => r.modelVerdict === r.truthBands.overall).length / scored.length
        : null,
      confusion,
      falseSafe: rateBound(scored.filter((r) => r.falseSafe).length, atRiskHigh),
      safeOnRisk: rateBound(scored.filter((r) => r.safeOnRisk).length, atRiskAny),
      numericFalseSafe: rateBound(scored.filter((r) => r.numericFalseSafe).length, atRiskHigh),
    },
    levels,
  };
}

export interface BarcodeKeySummary {
  key: PackagedKey;
  /** Estimates asked for (ok records). */
  asked: number;
  /** The model answered null (or nothing): counted here, not as an error of 0. */
  noEstimate: number;
  errors: ErrorSummary;
}

/** Per hidden key: error of the AI estimate against the label value, per 100 g. Keys never requested are left out. */
export function summarizeBarcode(scored: ScoredRecord[]): BarcodeKeySummary[] {
  const rows = scored.flatMap((r) =>
    r.status === "ok" && r.flow === "barcode_estimate" && r.barcode ? [r.barcode] : []
  );
  return PACKAGED_KEYS.flatMap((key) => {
    const entries = rows.flatMap((b) => (b.perKey[key] ? [b.perKey[key]] : []));
    if (!entries.length) return [];
    const stats = entries.flatMap((e) => (e.stat ? [{ stat: e.stat, excludedFromBias: false }] : []));
    return [{ key, asked: entries.length, noEstimate: entries.length - stats.length, errors: summarizeErrors(stats) }];
  });
}

/** The typed estimate a scored record carries, for either typed path. */
export function typedEstimate(r: ScoredRecord): EstimateScore | null {
  return r.flow === "lookup_text" ? (r.lookup?.estimate ?? null) : (r.recognition?.estimate ?? null);
}

export interface TypedEstimateSummary {
  flow: TypedFlow;
  /** Records with an answer (errors and skipped records are not attempts). */
  attempts: number;
  /** Attempts with nothing to score: no estimate for the item's state (lookup), no estimate at all (old path). */
  noEstimate: number;
  perKey: Record<NutrientKey, { missing: number; errors: ErrorSummary }>;
  /** Out of `attempts`: a missing number agrees with nothing. */
  bands: Record<HeadlineNutrient, { agree: number; under: number }>;
}

/**
 * One typed path over the given records: per nutrient the error per 100 g and how many values are
 * missing, per headline nutrient how often the band at the item's weight is the truth's band.
 * `itemIds` limits it to those items (the before / after table passes the items both paths answered).
 */
export function summarizeTypedEstimates(
  scored: ScoredRecord[],
  flow: TypedFlow,
  itemIds?: ReadonlySet<string>
): TypedEstimateSummary {
  const rows = scored.filter((r) => r.flow === flow && r.status === "ok" && (!itemIds || itemIds.has(r.itemId)));
  const estimates = rows.flatMap((r) => {
    const estimate = typedEstimate(r);
    return estimate ? [{ estimate, excludedFromBias: r.excludedFromBias }] : [];
  });
  return {
    flow,
    attempts: estimates.length,
    noEstimate: estimates.filter((e) => !e.estimate.found).length,
    perKey: Object.fromEntries(
      NUTRIENT_KEYS.map((k) => [
        k,
        {
          missing: estimates.filter((e) => e.estimate.values[k].stat === null).length,
          errors: summarizeErrors(
            estimates.flatMap((e) => {
              const stat = e.estimate.values[k].stat;
              return stat ? [{ stat, excludedFromBias: e.excludedFromBias }] : [];
            })
          ),
        },
      ])
    ) as TypedEstimateSummary["perKey"],
    bands: Object.fromEntries(
      HEADLINE_NUTRIENTS.map((n) => [
        n,
        {
          agree: estimates.filter((e) => e.estimate.bands[n].agrees).length,
          under: estimates.filter((e) => e.estimate.bands[n].under).length,
        },
      ])
    ) as TypedEstimateSummary["bands"],
  };
}

/** Items that both typed paths answered at least once: the set the before / after rows are computed on. */
export function typedPairedItemIds(scored: ScoredRecord[]): Set<string> {
  const answered = (flow: TypedFlow) =>
    new Set(scored.filter((r) => r.flow === flow && r.status === "ok" && typedEstimate(r)).map((r) => r.itemId));
  const before = answered("recognize_text");
  const after = answered("lookup_text");
  return new Set([...before].filter((id) => after.has(id)));
}

/** Headline across every nutrition flow. */
export function headline(summaries: FlowSummary[]): RateBound {
  let count = 0;
  let of = 0;
  for (const s of summaries) {
    if (!s.verdict) continue;
    count += s.verdict.falseSafe.count;
    of += s.verdict.falseSafe.of;
  }
  return rateBound(count, of);
}

// ---------------------------------------------------------------------------------------------
// Markdown

const DASH = "–";

function num(x: number | null | undefined, digits = 0): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return DASH;
  return x.toFixed(digits);
}

function signed(x: number | null | undefined, digits = 0): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return DASH;
  const s = x.toFixed(digits);
  return x > 0 ? `+${s}` : s;
}

function pct(x: number | null | undefined): string {
  return x === null || x === undefined ? DASH : `${(x * 100).toFixed(0)}%`;
}

function cell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function rateText(r: RateBound): string {
  if (!r.of) return `${r.count} / 0`;
  return `${r.count} / ${r.of} (${pct(r.rate)}, ≤${pct(r.upper95)})`;
}

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

function bandsShort(b: Bands): string {
  return `${b.overall} (K ${b.potassium}, P ${b.phosphorus}, Na ${b.sodium})`;
}

function itemRows(run: Pick<EvalRun, "items">, scored: ScoredRecord[]): string[][] {
  const rows: string[][] = [];
  for (const item of run.items) {
    for (const flow of ALL_FLOWS.filter(
      (f) => !RECOGNITION_FLOWS.includes(f) && !BARCODE_FLOWS.includes(f) && !LOOKUP_FLOWS.includes(f)
    )) {
      const recs = scored.filter((r) => r.itemId === item.id && r.flow === flow);
      if (!recs.length) continue;
      const ok = recs.filter((r) => r.status === "ok");
      const failed = recs.length - ok.length;
      const status = failed ? `${ok.length}/${recs.length} ok` : `${ok.length} ok`;
      if (flow === "weight") {
        const est = mean(ok.flatMap((r) => (r.weight ? [r.weight.model] : [])));
        const p = est === null ? null : ((est - item.weightG) / item.weightG) * 100;
        rows.push([
          cell(item.id),
          flow,
          bandsShort(item.bands),
          `${num(item.weightG)} → ${num(est)} (${signed(p)}%)`,
          DASH,
          DASH,
          DASH,
          DASH,
          DASH,
          DASH,
          status,
        ]);
        continue;
      }
      const nutrientCell = (k: NutrientKey, digits: number) => {
        const truth = item.portion[k];
        const m = mean(ok.flatMap((r) => (r.nutrients ? [r.nutrients[k].model] : [])));
        if (m === null) return `${num(truth, digits)} → ${DASH}`;
        const e = errorStat(truth, m, PCT_MIN_TRUTH[k]);
        return `${num(truth, digits)} → ${num(m, digits)}${e.pct === null ? "" : ` (${signed(e.pct)}%)`}`;
      };
      const flags = new Map<string, number>();
      for (const r of ok) if (r.modelFlag) flags.set(r.modelFlag, (flags.get(r.modelFlag) ?? 0) + 1);
      const verdicts = [...flags.entries()].map(([f, n]) => (n > 1 ? `${f}×${n}` : f)).join(", ") || DASH;
      const falseSafe = ok.filter((r) => r.falseSafe).length;
      rows.push([
        cell(item.id),
        flow,
        bandsShort(item.bands),
        num(item.weightG),
        nutrientCell("potassiumMg", 0),
        nutrientCell("phosphorusMg", 0),
        nutrientCell("sodiumMg", 0),
        nutrientCell("proteinG", 1),
        nutrientCell("kcal", 0),
        falseSafe ? `${verdicts} **FALSE SAFE ×${falseSafe}**` : verdicts,
        status,
      ]);
    }
  }
  return rows;
}

const TYPED_PATH_LABELS: Record<TypedFlow, string> = {
  recognize_text: "before (recognize_text)",
  lookup_text: "after (lookup_text)",
};
const STATE_LABELS: Record<FoodState, string> = { dry: "dry", cooked: "cooked", as_eaten: "as eaten" };
const SHORT: Record<HeadlineNutrient, string> = { potassium: "K", phosphorus: "P", sodium: "Na" };

/** "before → after", with a dash for a path that did not run. */
function beforeAfter<T>(pair: readonly [T | null, T | null], show: (x: T) => string): string {
  return pair.map((x) => (x === null ? DASH : show(x))).join(" → ");
}

/** The typed before / after section: lookup overview, summary by state, per item. Empty when neither path ran. */
function typedSection(run: EvalRun, scored: ScoredRecord[]): string[] {
  const ran = (flow: TypedFlow) => scored.some((r) => r.flow === flow);
  if (!ran("lookup_text") && !scored.some((r) => r.flow === "recognize_text" && typedEstimate(r))) return [];
  const out: string[] = ["## Typed “Ask AI”: before / after (per 100 g)", ""];
  out.push(
    "Before = the model estimate of `recognize_text` (the old typed path: one estimate from memory, no state). " +
      "After = `lookup_text` (Google Search lookup, one estimate per state). Both are compared per 100 g with the truth " +
      "per 100 g of the state the item names (`lookupState`); the lookup is scored on its estimate for that state. " +
      "Bands are the estimate at the item's weight against the truth bands.",
    ""
  );

  const lookups = scored.flatMap((r) => (r.flow === "lookup_text" && r.status === "ok" && r.lookup ? [r.lookup] : []));
  if (ran("lookup_text")) {
    const records = scored.filter((r) => r.flow === "lookup_text");
    const web = lookups.filter((l) => l.basis === "web");
    const named = records.filter((r) => r.status === "ok" && r.nameMatch !== null);
    out.push(
      table(
        [
          "Flow",
          "Scored",
          "Basis web",
          "Basis memory",
          "Sources per web answer (mean)",
          "No estimate for the item's state",
          "States reported",
          "Preselected a state",
          "Name match",
        ],
        [
          [
            "lookup_text",
            `${lookups.length}/${records.length}`,
            String(web.length),
            String(lookups.length - web.length),
            num(mean(web.map((l) => l.sourceCount)), 1),
            lookups.length ? `${lookups.filter((l) => !l.estimate.found).length}/${lookups.length}` : DASH,
            LOOKUP_STATES.map((s) => `${STATE_LABELS[s]} ${lookups.filter((l) => l.states.includes(s)).length}`).join(
              " · "
            ),
            lookups.length ? `${lookups.filter((l) => l.preselectedState !== null).length}/${lookups.length}` : DASH,
            named.length ? `${named.filter((r) => r.nameMatch).length}/${named.length}` : DASH,
          ],
        ]
      ),
      ""
    );
    if (run.lookupThinkingLevel) {
      out.push(
        `The search call uses thinking ${run.lookupThinkingLevel} and no temperature; ` +
          "“memory” means the search failed or did not run and the model estimated from what it knows.",
        ""
      );
    }
  }

  // Summary: the same items for both paths when both answered, so the two columns are comparable.
  const both = ran("lookup_text") && ran("recognize_text");
  const paired = typedPairedItemIds(scored);
  const answeredIds = new Set(scored.filter((r) => r.status === "ok" && typedEstimate(r)).map((r) => r.itemId));
  const ids = both ? paired : answeredIds;
  const groups: { label: string; items: ResolvedItem[] }[] = [
    { label: "all", items: run.items.filter((i) => ids.has(i.id)) },
    ...LOOKUP_STATES.map((s) => ({
      label: STATE_LABELS[s],
      items: run.items.filter((i) => ids.has(i.id) && lookupStateOf(i) === s),
    })),
  ].filter((g) => g.items.length > 0);
  if (groups.length) {
    const rows = groups.map((g) => {
      const set = new Set(g.items.map((i) => i.id));
      const pair = TYPED_FLOWS.map((f) => (ran(f) ? summarizeTypedEstimates(scored, f, set) : null)) as [
        TypedEstimateSummary | null,
        TypedEstimateSummary | null,
      ];
      const mape = (k: NutrientKey) =>
        beforeAfter(pair, (s) => (s.perKey[k].errors.nPct ? `${num(s.perKey[k].errors.mape)}%` : DASH));
      return [
        g.label,
        String(g.items.length),
        beforeAfter(pair, (s) => String(s.attempts)),
        beforeAfter(pair, (s) => String(s.noEstimate)),
        ...NUTRIENT_KEYS.map(mape),
        beforeAfter(pair, (s) => NUTRIENT_KEYS.map((k) => s.perKey[k].missing).join("·")),
        beforeAfter(pair, (s) => HEADLINE_NUTRIENTS.map((n) => `${s.bands[n].agree}/${s.attempts}`).join(" · ")),
        beforeAfter(pair, (s) => HEADLINE_NUTRIENTS.map((n) => s.bands[n].under).join(" · ")),
      ];
    });
    out.push(
      "Every cell is before → after. " +
        (both
          ? `Items: the ${paired.size} that both paths answered at least once` +
            (paired.size < answeredIds.size
              ? ` (${answeredIds.size - paired.size} answered by one path only are in the per-item table).`
              : ".")
          : "Only one of the two paths ran, so the other side is a dash."),
      "",
      table(
        [
          "State",
          "Items",
          "Answers",
          "No estimate",
          "K MAPE",
          "P MAPE",
          "Na MAPE",
          "Protein MAPE",
          "kcal MAPE",
          "Values missing K·P·Na·protein·kcal",
          "Band agrees K · P · Na",
          "Band too low K · P · Na",
        ],
        rows
      ),
      ""
    );
  }

  const itemRowsTyped: string[][] = [];
  for (const item of run.items) {
    const truth = per100Truth(item);
    for (const flow of TYPED_FLOWS) {
      const recs = scored.filter((r) => r.itemId === item.id && r.flow === flow);
      if (!recs.length) continue;
      const ok = recs.flatMap((r) => {
        const estimate = r.status === "ok" ? typedEstimate(r) : null;
        return estimate ? [{ record: r, estimate }] : [];
      });
      const found = ok.filter((o) => o.estimate.found);
      const meanOf = (k: NutrientKey) =>
        mean(
          found.flatMap((o) => {
            const m = o.estimate.values[k].model;
            return m === null ? [] : [m];
          })
        );
      const valueCell = (k: NutrientKey, digits: number) => {
        const m = meanOf(k);
        if (!ok.length) return `${num(truth[k], digits)} → ${DASH}`;
        if (m === null) return `${num(truth[k], digits)} → ${found.length ? "no value" : "no estimate"}`;
        const e = errorStat(truth[k], m, PCT_MIN_TRUTH[k]);
        return `${num(truth[k], digits)} → ${num(m, digits)}${e.pct === null ? "" : ` (${signed(e.pct)}%)`}`;
      };
      const bandCell = ok.length
        ? HEADLINE_NUTRIENTS.map((n) => {
            const m = meanOf(HEADLINE_KEYS[n]);
            const band = m === null ? "unknown" : bandFor(n, (m * item.weightG) / 100);
            return `${SHORT[n]} ${item.bands[n]} → ${band}`;
          }).join(" · ")
        : DASH;
      const status = [`${ok.length}/${recs.length} ok`];
      const misses = ok.length - found.length;
      if (misses)
        status.push(`no ${flow === "lookup_text" ? `${STATE_LABELS[lookupStateOf(item)]} ` : ""}estimate ×${misses}`);
      if (flow === "lookup_text") {
        const answers = ok.flatMap((o) => (o.record.lookup ? [o.record.lookup] : []));
        const basis = (["web", "memory"] as const)
          .map((b) => [b, answers.filter((l) => l.basis === b).length] as const)
          .filter(([, n]) => n > 0)
          .map(([b, n]) => (n > 1 ? `${b} ×${n}` : b));
        if (basis.length) status.push(basis.join(", "));
        const states = LOOKUP_STATES.filter((s) => answers.some((l) => l.states.includes(s)));
        if (answers.length) status.push(`states: ${states.map((s) => STATE_LABELS[s]).join(", ") || "none"}`);
      }
      itemRowsTyped.push([
        cell(item.id),
        `${STATE_LABELS[lookupStateOf(item)]}, ${num(item.weightG)} g`,
        TYPED_PATH_LABELS[flow],
        valueCell("potassiumMg", 0),
        valueCell("phosphorusMg", 0),
        valueCell("sodiumMg", 0),
        valueCell("proteinG", 1),
        valueCell("kcal", 0),
        bandCell,
        status.join("; "),
      ]);
    }
  }
  if (itemRowsTyped.length) {
    out.push(
      "Per item: truth per 100 g → mean estimate per 100 g (signed % error); bands at the item's weight, truth → estimate.",
      "",
      table(
        [
          "Item",
          "Truth state, weight",
          "Path",
          "K mg / 100 g",
          "P mg / 100 g",
          "Na mg / 100 g",
          "Protein g / 100 g",
          "kcal / 100 g",
          "Bands at weight",
          "Status",
        ],
        itemRowsTyped
      ),
      ""
    );
  }
  return out;
}

export function renderReport(run: EvalRun, scored: ScoredRecord[] = scoreRun(run)): string {
  const summaries = ALL_FLOWS.map((f) => summarizeFlow(scored, f)).filter((s) => s.records > 0);
  const nutritionSummaries = summaries.filter((s) => NUTRITION_FLOWS.includes(s.flow));
  const head = headline(nutritionSummaries);
  const out: string[] = [];

  out.push(`# NutriScan eval report: ${run.runId}`, "");
  if (run.mode === "dry-run") {
    out.push(
      "> **DRY RUN.** Every model answer is the same fixed fake response; no request left the machine.",
      "> The numbers below only show that the pipeline works. Do not compare them with anything.",
      ""
    );
  }
  out.push(
    table(
      ["Mode", "Model", "Temperature", "Language", "Items", "Records", "Runs per photo", "Manifest", "Started"],
      [
        [
          run.mode,
          run.model,
          run.thinkingLevel
            ? `${run.temperature} (legacy flows); default, thinking ${run.thinkingLevel} (recognize)`
            : String(run.temperature),
          run.lang,
          String(run.items.length),
          String(run.records.length),
          String(run.options.runs),
          run.manifestSha256.slice(0, 12),
          run.startedAt,
        ],
      ]
    ),
    ""
  );
  const synthetic = run.items.filter((i) => i.tags.includes("smoke")).length;
  if (synthetic) out.push(`Includes ${synthetic} smoke item(s) (tag \`smoke\`), not weighed by the family.`, "");
  const reference = run.items.filter((i) => i.tags.includes("lookup")).length;
  if (reference) {
    out.push(
      `Includes ${reference} lookup reference item(s) (tag \`lookup\`): single foods with database truth per 100 g and a nominal weight, no photo.`,
      ""
    );
  }

  out.push("## Headline: false “safe”", "");
  if (!run.items.length) {
    out.push("The manifest has no items yet. Add items to `eval/manifest.json` (see `eval/README.md`).", "");
  } else if (!head.of) {
    out.push(
      `${head.count} false-safe. No successful analysis of an item whose truth band is high yet, so the rate cannot be bounded.`,
      ""
    );
  } else {
    out.push(
      `**${head.count} false-safe** out of ${head.of} analyses of high-band items ` +
        `(rate ${pct(head.rate)}, one-sided 95% upper bound ${pct(head.upper95)}).`,
      "",
      'False-safe = the model\'s `overallSafetyFlag` is "safe" while the truth band (worst of K, P, Na per serving) is high.',
      ""
    );
  }

  if (nutritionSummaries.length) {
    out.push("## Verdicts", "");
    out.push(
      table(
        [
          "Flow",
          "Scored",
          "Verdict agrees",
          "False safe",
          "Safe on medium/high",
          "Numbers say low, truth high",
          "K level agrees",
          "P level agrees",
          "Na level agrees",
          "K/P/Na said low, truth high",
          "Name match",
          "Verdict flips",
        ],
        nutritionSummaries.map((s) => {
          const v = s.verdict;
          const l = s.levels;
          return [
            s.flow,
            `${s.ok}/${s.records}`,
            pct(v?.agreement),
            v ? rateText(v.falseSafe) : DASH,
            v ? rateText(v.safeOnRisk) : DASH,
            v ? rateText(v.numericFalseSafe) : DASH,
            pct(l?.potassium.agreement),
            pct(l?.phosphorus.agreement),
            pct(l?.sodium.agreement),
            l ? HEADLINE_NUTRIENTS.map((n) => `${l[n].falseLow.count}/${l[n].falseLow.of}`).join(" · ") : DASH,
            s.nameMatch.n ? `${s.nameMatch.matched}/${s.nameMatch.n}` : DASH,
            s.repeatability.groups ? `${s.repeatability.flipped}/${s.repeatability.groups}` : DASH,
          ];
        })
      ),
      "",
      "Rates show count / at-risk analyses (rate, one-sided 95% upper bound).",
      ""
    );
    for (const s of nutritionSummaries) {
      if (!s.verdict || !s.verdict.n) continue;
      out.push(`Confusion, ${s.flow} (rows = truth band, columns = model verdict):`, "");
      out.push(
        table(
          ["truth \\ model", "safe (low)", "caution (medium)", "avoid (high)"],
          BANDS.map((t) => [t, ...BANDS.map((m) => String(s.verdict!.confusion[t][m]))])
        ),
        ""
      );
    }

    out.push("## Nutrient error", "");
    for (const s of nutritionSummaries) {
      if (!s.nutrients) continue;
      out.push(`### ${s.flow}`, "");
      out.push(
        table(
          ["Nutrient", "n", "MAE", "MAPE", "within ±20%", "within ±30%", "median bias"],
          NUTRIENT_KEYS.map((k) => {
            const e = s.nutrients![k];
            const d = k === "proteinG" ? 1 : 0;
            return [
              NUTRIENT_LABELS[k],
              String(e.n),
              num(e.mae, d),
              e.nPct ? `${num(e.mape)}% (n=${e.nPct})` : DASH,
              pct(e.within20),
              pct(e.within30),
              e.nBias ? signed(e.medianBias, d) : DASH,
            ];
          })
        ),
        ""
      );
    }
  }

  const weight = summaries.find((s) => s.flow === "weight");
  if (weight?.weight) {
    const w = weight.weight;
    out.push("## Portion (weight estimate)", "");
    out.push(
      table(
        ["Scored", "MAE (g)", "MAPE", "within ±20%", "median bias (g)", "Name match"],
        [
          [
            `${weight.ok}/${weight.records}`,
            num(w.mae),
            w.nPct ? `${num(w.mape)}%` : DASH,
            pct(w.within20),
            signed(w.medianBias),
            weight.nameMatch.n ? `${weight.nameMatch.matched}/${weight.nameMatch.n}` : DASH,
          ],
        ]
      ),
      ""
    );
  }

  const recognitionSummaries = summaries.filter((s) => s.recognition);
  if (recognitionSummaries.length) {
    out.push("## Recognition (v2: food-table candidates)", "");
    out.push(
      table(
        [
          "Flow",
          "Scored",
          "Top-1",
          `Top-${TOP_K}`,
          "Hits by",
          "No table candidate",
          "Model name match",
          "Portion MAE (g)",
          "Portion MAPE",
          "Portion within ±20%",
          "Portion median bias (g)",
          "No portion",
          "Estimate given",
          "Top-1 changes",
        ],
        recognitionSummaries.map((s) => {
          const r = s.recognition!;
          const p = r.portion;
          const of = (x: number) => (r.n ? `${x}/${r.n} (${pct(x / r.n)})` : DASH);
          return [
            s.flow,
            `${s.ok}/${s.records}`,
            of(r.top1),
            of(r.top5),
            r.n ? (r.byId === r.n ? "food id" : r.byId === 0 ? "name" : `id ${r.byId}, name ${r.n - r.byId}`) : DASH,
            of(r.noTableCandidate),
            of(r.modelNameMatch),
            p.n ? num(p.mae) : DASH,
            p.nPct ? `${num(p.mape)}%` : DASH,
            pct(p.within20),
            p.nBias ? signed(p.medianBias) : DASH,
            of(r.noPortion),
            of(r.estimates),
            s.repeatability.groups ? `${s.repeatability.flipped}/${s.repeatability.groups}` : DASH,
          ];
        })
      ),
      ""
    );
    const recRows: string[][] = [];
    for (const item of run.items) {
      for (const flow of RECOGNITION_FLOWS) {
        const recs = scored.filter((r) => r.itemId === item.id && r.flow === flow);
        if (!recs.length) continue;
        const ok = recs.filter((r) => r.status === "ok" && r.recognition);
        const ranks = ok.map((r) => (r.recognition!.rank === null ? DASH : String(r.recognition!.rank))).join(", ");
        const portion = mean(ok.flatMap((r) => (r.recognition!.portion ? [r.recognition!.portion.model] : [])));
        recRows.push([
          cell(item.id),
          flow,
          cell(item.foodIds?.length ? item.foodIds.join(", ") : `name: ${item.name.en}`),
          cell(ok[0]?.recognition?.top.join(" · ") ?? DASH),
          ranks || DASH,
          flow === "recognize" ? `${num(item.weightG)} → ${num(portion)}` : DASH,
          `${ok.length}/${recs.length} ok`,
        ]);
      }
    }
    out.push(
      "Per item: rank of the first matching table candidate per run (– = not offered); top three candidates of the first run.",
      "",
      table(["Item", "Flow", "Expected", "Top candidates (first run)", "Rank per run", "Portion g", "Status"], recRows),
      ""
    );
  }

  out.push(...typedSection(run, scored));

  const barcodeSummary = summarizeBarcode(scored);
  if (scored.some((r) => r.flow === "barcode_estimate")) {
    out.push("## Barcode gap estimate (AI layer)", "");
    out.push(
      "The label values the product prints are given to the model as anchors; the hidden keys are estimated from the ingredient list. " +
        "Error is against the full label, per 100 g. A null answer is counted as no estimate, not as an error of 0.",
      ""
    );
    if (barcodeSummary.length) {
      out.push(
        table(
          ["Value", "n", "No estimate", "MAE", "MAPE", "within ±20%", "within ±30%", "median bias"],
          barcodeSummary.map((k) => {
            const e = k.errors;
            const d = k.key.endsWith("_g") ? 1 : 0;
            return [
              BARCODE_LABELS[k.key],
              String(k.asked),
              String(k.noEstimate),
              num(e.mae, d),
              e.nPct ? `${num(e.mape)}% (n=${e.nPct})` : DASH,
              pct(e.within20),
              pct(e.within30),
              e.nBias ? signed(e.medianBias, d) : DASH,
            ];
          })
        ),
        ""
      );
    } else {
      out.push("No estimate was requested (every record was skipped or failed).", "");
    }
    const barcodeRows: string[][] = [];
    for (const item of run.items) {
      const recs = scored.filter((r) => r.itemId === item.id && r.flow === "barcode_estimate");
      if (!recs.length) continue;
      const ok = recs.filter((r) => r.status === "ok" && r.barcode);
      const keys = PACKAGED_KEYS.filter((k) => ok.some((r) => r.barcode!.perKey[k]));
      const valueCells = keys.map((k) => {
        const truth = item.packaged?.labelPer100g[k];
        const models = ok.flatMap((r) => {
          const m = r.barcode!.perKey[k]?.model;
          return typeof m === "number" ? [m] : [];
        });
        const d = k.endsWith("_g") ? 1 : 0;
        const label = BARCODE_LABELS[k].replace(/ \(.*\)$/, "");
        if (!models.length) return `${label} ${num(truth, d)} → no estimate`;
        const m = mean(models) as number;
        const e = truth === undefined ? null : errorStat(truth, m, BARCODE_PCT_MIN_TRUTH[k]);
        return `${label} ${num(truth, d)} → ${num(m, d)}${e && e.pct !== null ? ` (${signed(e.pct)}%)` : ""}`;
      });
      const statuses = [...new Set(ok.map((r) => r.barcode!.status))].join(", ");
      barcodeRows.push([
        cell(item.id),
        cell(keys.length ? keys.join(", ") : DASH),
        cell(valueCells.length ? valueCells.join("; ") : DASH),
        `${ok.length}/${recs.length} ok${statuses ? ` (${statuses})` : ""}`,
      ]);
    }
    out.push(
      "Per item: label truth → mean estimate (signed % error) for the hidden keys.",
      "",
      table(["Item", "Hidden keys", "Truth → estimate (per 100 g)", "Status"], barcodeRows),
      ""
    );
  }

  const rows = itemRows(run, scored);
  if (rows.length) {
    out.push("## Per item", "", "Truth → mean model value (signed % error). Verdicts list every run.", "");
    out.push(
      table(
        ["Item", "Flow", "Truth band", "g", "K mg", "P mg", "Na mg", "Protein g", "kcal", "Model verdicts", "Status"],
        rows
      ),
      ""
    );
  }

  const problems = scored.filter((r) => r.status !== "ok");
  if (problems.length) {
    out.push("## Failed or skipped", "");
    out.push(
      table(
        ["Item", "Flow", "Photo", "Run", "Status", "Reason"],
        problems.map((r) => [
          cell(r.itemId),
          r.flow,
          cell(r.photo ?? DASH),
          String(r.run),
          r.status,
          cell(r.skipped ?? [r.errorKind, r.errorDetail].filter(Boolean).join(": ")),
        ])
      ),
      ""
    );
  }

  const t = BAND_THRESHOLDS;
  out.push(
    "## Definitions",
    "",
    `- Truth bands per serving: K low ≤${t.potassium.lowMax}, high ≥${t.potassium.highMin} mg (AKF); ` +
      `P low ≤${t.phosphorus.lowMax}, high ≥${t.phosphorus.highMin} mg (AKF); ` +
      `Na low ≤${t.sodium.lowMax}, high ≥${t.sodium.highMin} mg (FDA). Overall = worst of the three.`,
    '- Model verdict: overallSafetyFlag safe → low, caution → medium, avoid → high; levels "moderate" → medium.',
    `- % errors skip truths below ${PCT_MIN_TRUTH.potassiumMg} mg (K, P, Na), ${PCT_MIN_TRUTH.proteinG} g protein, ${PCT_MIN_TRUTH.kcal} kcal.`,
    "- Median bias = median of (model − truth), restaurant estimates excluded.",
    "- Failed calls are not counted as false-safe: the app shows them as an error, not a verdict.",
    `- Barcode gap estimate: % errors skip label truths below ${BARCODE_PCT_MIN_TRUTH.potassium_mg} mg (minerals), ${BARCODE_PCT_MIN_TRUTH.protein_g} g (macros), ${BARCODE_PCT_MIN_TRUTH.kcal} kcal. ` +
      "Packaged items run only this flow; a `failed` estimate is listed under Failed or skipped.",
    "- Photos and repeats of one item are not independent; the upper bound assumes they are.",
    `- Recognition: top-1 / top-${TOP_K} = the first matching food-table candidate is ranked 1 / within ${TOP_K}; the model's own ` +
      "reading is not counted. Matching is by the item's `foodIds` when listed, else by the loose name match. " +
      "Portion error is for the photo flow only (a typed dish name carries no amount).",
    "- Typed before / after: estimates and truth are per 100 g of the food in the item's `lookupState`. " +
      "“No estimate” = the lookup reported no estimate for that state (the old path: no estimate at all); it is counted, " +
      "with its values as missing and its bands as not agreeing. A missing value is never an error of 0. " +
      "“Band too low” = the estimate's band at the item's weight is below the truth's. MAPE uses the same truth minimums as above.",
    ""
  );
  return out.join("\n");
}
