/**
 * Packaged-food lookup by barcode: Open Food Facts (OFF) first, USDA FoodData Central Branded Foods
 * (fdcBrandedService) as the second source. Read-only.
 *
 * Endpoint: `GET https://world.openfoodfacts.org/api/v2/product/<code>.json?fields=…`. API v2 is
 * deprecated in favour of v3 but still served; it keeps the flat `nutriments` object that v3.5
 * replaced, so this parser stays on v2 until a decision moves it (OFF change log, product schema 1003).
 * OFF asks every client to send a custom `User-Agent` of the form `AppName/Version (contact)`.
 *
 * Units. OFF normalises every `<nutrient>_100g` value to grams, except energy (`energy-kcal_100g`
 * is kcal, `energy-kj_100g` kJ). So minerals are `× 1000` to mg:
 *   potassium_mg = potassium_100g × 1000, the same for phosphorus, calcium, magnesium;
 *   sodium_mg    = sodium_100g × 1000, or, when only salt is given, salt_100g / 2.5 × 1000
 *                  (salt = sodium × 2.5, the EU labelling factor OFF itself uses);
 *   kcal         = energy-kcal_100g, or, when a label prints only kJ (common in the EU and India),
 *                  energy-kj_100g / 4.184, or energy_100g / 4.184 when `energy_unit` is kJ. A printed
 *                  energy stays a label value; it never becomes an AI estimate.
 * Anything missing or unreadable is null, never 0.
 *
 * Sanity caps (`capPer100g`, nutrientSources): the label map and OFF's estimate block each go through
 * the same physical limits per 100 g (sodium 39,500 mg, potassium 20,000 mg, phosphorus 5,000 mg,
 * calcium 10,000 mg, magnesium 5,000 mg, 100 g per macro and 105 g for the three together, 900 kcal).
 * A value over its cap is a data error and becomes unknown, never shown, and never the failed lookup.
 *
 * Gaps (D-060). Every value is exact where the label has it and estimated where it does not, with
 * its source kept per value (`SourcedAmount`). This service fills the first estimate layer from OFF's
 * own ingredient-based estimate; `labelEstimateService` adds the AI layer for what is still missing.
 * The OFF block, confirmed on a live read-only request on 2026-10-13
 * (`/api/v2/product/3017620422003.json?fields=nutriments,nutriments_estimated`, the product schema
 * does not document it):
 *   `product.nutriments_estimated` is a flat object of `<nutrient>_100g` keys, the same names and
 *   units as `nutriments` (grams per 100 g; no `_unit`, `_value` or `_serving` keys), e.g.
 *   `potassium_100g: 0.5063166`, `phosphorus_100g: 0.155896`, `calcium_100g: 0.107269704`,
 *   `magnesium_100g: 0.06500264` (plus ~50 others: vitamins, fatty acids, `water_100g`…).
 *   OFF computes it in ProductOpener::NutritionEstimation (`estimate_nutrients_from_ingredients`):
 *   each top-level ingredient's `percent_estimate` × its CIQUAL row (middle-bound values), summed.
 *   CIQUAL also has energy, protein, carbohydrate, fat, sodium and salt columns, so
 *   `energy-kcal_100g`, `proteins_100g`, `carbohydrates_100g`, `fat_100g`, `sodium_100g` and
 *   `salt_100g` are read too, but the live sample carried none of them (only the minerals); many
 *   products (e.g. 5449000000996) have no block at all.
 * The block goes through the same mapping as the label (g → mg, salt → sodium) and fills only the
 * slots the label leaves empty: an estimate never overrides a label value. A block that is not an
 * object is ignored. An estimated macro that pushes the merged protein + carbs + fat over 105 g is
 * dropped (`dropInconsistentEstimates`).
 *
 * Product details beyond the numbers (verified on a live read-only request, 2026-12-10, code
 * 0016000275287): `quantity` is the printed package size ("18 oz (510 g)"); `categories_tags` lists
 * category ids from general to specific ("en:breakfast-cereals" last); `additives_tags` lists the
 * additives OFF parsed from the ingredients ("en:e340", "en:e340iii"). They feed the AI estimate
 * (labelEstimateService) and the phosphate-additive check; all three are optional and read leniently.
 *
 * Second source (USDA FoodData Central, Branded Foods; details in fdcBrandedService). Both lookups
 * start together; OFF stays the primary answer:
 *   - OFF has the product: USDA gets `config.fdc.graceMs` (3 s) more to answer and is then cancelled,
 *     so the second source delays a result by that much at most. A USDA record is used only when the
 *     two labels agree on energy (`labelsAgree`); otherwise it is likely another recipe or a reused
 *     code, and none of its numbers or text is taken. An agreeing record fills what OFF leaves empty
 *     (values, then name, brand, serving, ingredient list, package size, category). Its printed
 *     values are label data (source "label"); the ones USDA worked out from the label's % Daily Value
 *     are rounded, so they are "label_dv" and shown as estimates. Both sit above OFF's
 *     ingredient-based estimate. USDA macros are left out when they break the macro sum.
 *     An OFF label value stays, with one exception: a mineral on which the two labels conflict takes
 *     the higher value, and a mineral far below a disagreeing record's becomes unknown (`mergeLabelLayers`).
 *   - OFF does not have it, or failed: USDA is waited for up to its own timeout, and its record alone
 *     is the product (`source: "usda"`).
 *   - Neither has it: OFF's error is thrown as before. A failed USDA lookup is never an error by
 *     itself; it is the same as "not in USDA".
 * `dataSources` lists the databases whose data the product shows, for the attribution lines.
 *
 * Failures throw `BarcodeLookupError` (`not_found`, `network`, `invalid_response`); the service
 * never shows UI.
 */
import { z } from "zod";
import { logger } from "../utils/logger";
import fdcBrandedService, { type FdcBrandedFood } from "./fdcBrandedService";
import { config } from "../config";
import type { NutrientSource } from "../types/analysis";
import { phosphateAdditiveFlag } from "../utils/verdict";
import {
  MACRO_KEYS,
  MACRO_SUM_MAX_G,
  PER100G_KEYS,
  amountsOf,
  capPer100g,
  dropInconsistentEstimates,
  fillUnknown,
  sourced,
  type Per100gAmounts,
  type Per100gKey,
  type SourcedPer100g,
} from "../utils/nutrientSources";

export const OFF_PRODUCT_URL = "https://world.openfoodfacts.org/api/v2/product";
/** OFF's required client identification (https://openfoodfacts.github.io/openfoodfacts-server/api/). */
export const OFF_USER_AGENT = "NutriScan/1.4.0 (private family app, Expo React Native)";
export const OFF_TIMEOUT_MS = 10_000;
/** Only the fields this parser reads; keeps the response small. */
const OFF_FIELDS = [
  "code",
  "product_name",
  "product_name_en",
  "brands",
  "serving_quantity",
  "serving_quantity_unit",
  "ingredients_text",
  "ingredients_text_en",
  "quantity",
  "categories_tags",
  "additives_tags",
  "nutriments",
  "nutriments_estimated",
].join(",");

/** Salt to sodium: salt (g) = sodium (g) × 2.5. */
export const SALT_PER_SODIUM = 2.5;
/** Kilojoules per kilocalorie (the thermochemical calorie, the factor food labels use). */
export const KJ_PER_KCAL = 4.184;

/** Plain per-100 g numbers, null where unknown (same keys and units as `ModelEstimatePer100g`). */
export type BarcodePer100g = Per100gAmounts;

export interface BarcodeProduct {
  code: string;
  /** Product name as printed (English when OFF has it); null when OFF has none. */
  name: string | null;
  /** First brand listed. */
  brand: string | null;
  /** Every value with its source: label, OFF's estimate, or unknown (the AI layer comes later, D-060). */
  per100g: SourcedPer100g;
  /** The same numbers without sources, for callers that only need numbers. */
  per100gAmounts: BarcodePer100g;
  /** One serving in grams, from the label; null when absent or not given in grams. */
  servingGrams: number | null;
  ingredientsText: string | null;
  /** Package size as printed ("18 oz (510 g)"); null when OFF has none. */
  quantityText: string | null;
  /** The most specific English category OFF files the product under ("Breakfast cereals"); null when it has none. */
  category: string | null;
  /** Additive codes OFF parsed from the ingredients, as E-numbers ("E340", "E450"); empty when it lists none. */
  additiveCodes: string[];
  /** Where the product record came from: OFF, or USDA FoodData Central when OFF does not have it. */
  source: BarcodeDataSource;
  /** Every database this product's data came from, primary first (for the attribution lines). */
  dataSources: BarcodeDataSource[];
}

export type BarcodeDataSource = "openfoodfacts" | "usda";

export type BarcodeLookupErrorKind = "not_found" | "network" | "invalid_response";

export class BarcodeLookupError extends Error {
  readonly kind: BarcodeLookupErrorKind;
  readonly status?: number;

  constructor(kind: BarcodeLookupErrorKind, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "BarcodeLookupError";
    this.kind = kind;
    this.status = options.status;
  }
}

export function isBarcodeLookupError(error: unknown): error is BarcodeLookupError {
  return (
    error instanceof BarcodeLookupError ||
    (typeof error === "object" && error !== null && (error as BarcodeLookupError).name === "BarcodeLookupError")
  );
}

// OFF returns numbers, numeric strings or nothing; everything else is treated as unknown.
const looseValue = z.unknown().optional();
const envelopeSchema = z.looseObject({
  status: z.union([z.number(), z.string()]).optional(),
  product: z
    .looseObject({
      product_name: looseValue,
      product_name_en: looseValue,
      brands: looseValue,
      serving_quantity: looseValue,
      serving_quantity_unit: looseValue,
      ingredients_text: looseValue,
      ingredients_text_en: looseValue,
      quantity: looseValue,
      // Read leniently: tags that are not a list of strings are ignored, never a failed lookup.
      categories_tags: z.unknown().optional(),
      additives_tags: z.unknown().optional(),
      nutriments: z.record(z.string(), z.unknown()).optional(),
      // Read leniently: a malformed estimate block is ignored, never a failed lookup.
      nutriments_estimated: z.unknown().optional(),
    })
    .optional(),
});

/** A finite number ≥ 0 (or a numeric string of one); otherwise null. */
function amount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Grams → milligrams, rounded off float noise (0.0428 × 1000 = 42.800000000000004). */
function gToMg(grams: number | null): number | null {
  return grams === null ? null : Math.round(grams * 1000 * 1000) / 1000;
}

/** kJ → kcal, to one decimal. */
function kjToKcal(kj: number | null): number | null {
  return kj === null ? null : Math.round((kj / KJ_PER_KCAL) * 10) / 10;
}

/** Map OFF `nutriments` (per 100 g, grams except energy) to the app's per-100 g shape. No caps here. */
export function mapNutriments(n: Record<string, unknown> | undefined): BarcodePer100g {
  const get = (key: string) => amount(n?.[`${key}_100g`]);
  const sodiumG = get("sodium");
  const saltG = get("salt");
  const energyUnit = typeof n?.energy_unit === "string" ? n.energy_unit.trim().toLowerCase() : "";
  const kcal = get("energy-kcal") ?? kjToKcal(get("energy-kj") ?? (energyUnit === "kj" ? get("energy") : null));
  return {
    kcal,
    protein_g: get("proteins"),
    carbs_g: get("carbohydrates"),
    fat_g: get("fat"),
    potassium_mg: gToMg(get("potassium")),
    phosphorus_mg: gToMg(get("phosphorus")),
    sodium_mg: gToMg(sodiumG ?? (saltG === null ? null : saltG / SALT_PER_SODIUM)),
    calcium_mg: gToMg(get("calcium")),
    magnesium_mg: gToMg(get("magnesium")),
  };
}

/** The label (`nutriments`) in the app's shape, with the physical limits applied (`capPer100g`). */
export function mapLabelNutriments(n: Record<string, unknown> | undefined): BarcodePer100g {
  return capPer100g(mapNutriments(n));
}

/**
 * OFF's ingredient-based estimate (`nutriments_estimated`) in the app's shape: the label mapping,
 * then the same physical limits as the label (`capPer100g`). Anything that is not an object maps to all null.
 */
export function mapEstimatedNutriments(block: unknown): BarcodePer100g {
  const record =
    block !== null && typeof block === "object" && !Array.isArray(block)
      ? (block as Record<string, unknown>)
      : undefined;
  return capPer100g(mapNutriments(record));
}

/**
 * Label values first, then OFF's estimate in the slots the label leaves empty. Both inputs are capped
 * again here (callers may pass raw maps), and an estimated macro that breaks the merged macro sum goes.
 */
export function combineLabelAndEstimate(label: BarcodePer100g, estimated: BarcodePer100g): SourcedPer100g {
  const capped = capPer100g(label);
  const fromLabel = {} as SourcedPer100g;
  for (const key of PER100G_KEYS) fromLabel[key] = sourced(capped[key], "label");
  return withOffEstimate(fromLabel, estimated);
}

/** OFF's estimate in the slots still unknown; an estimated macro that breaks the merged macro sum goes. */
function withOffEstimate(values: SourcedPer100g, estimated: BarcodePer100g): SourcedPer100g {
  return dropInconsistentEstimates(fillUnknown(values, capPer100g(estimated), "off_estimate"));
}

/** Two labels' energy may differ by rounding and small recipe changes, not by more than this. */
export const LABEL_ENERGY_TOLERANCE = 0.25;
export const LABEL_ENERGY_TOLERANCE_KCAL = 30;

/**
 * False when both labels print energy and the two differ by more than 25 % and more than 30 kcal per
 * 100 g: the records are then likely different recipes (or a reused code), and their numbers are not
 * mixed. True when either has no energy: there is nothing to compare.
 */
export function labelsAgree(primary: BarcodePer100g, secondary: BarcodePer100g): boolean {
  const a = primary.kcal;
  const b = secondary.kcal;
  if (a === null || b === null) return true;
  const diff = Math.abs(a - b);
  return diff <= LABEL_ENERGY_TOLERANCE_KCAL || diff <= LABEL_ENERGY_TOLERANCE * Math.max(a, b);
}

/** The minerals a kidney diet counts: the ones where a too-low number is the harmful error. */
export const MINERAL_KEYS: readonly Per100gKey[] = [
  "potassium_mg",
  "phosphorus_mg",
  "sodium_mg",
  "calcium_mg",
  "magnesium_mg",
];
/**
 * Two agreeing labels conflict on a mineral when one is more than 20 % above the other and at least
 * 25 mg apart: more than per-serving rounding explains (a label rounds sodium and potassium to 5 or
 * 10 mg per serving).
 */
export const MINERAL_CONFLICT_RATIO = 1.2;
export const MINERAL_CONFLICT_MIN_MG = 25;
/** Against a record that disagrees on energy, only a gross gap (more than double) casts doubt on a value. */
export const MINERAL_DOUBT_RATIO = 2;

/**
 * The primary label (OFF) combined with a second label for the same barcode (USDA), both per 100 g in
 * app units.
 * When the labels agree on energy (`labelsAgree`):
 *   - an empty slot on the primary is filled from the second;
 *   - a mineral both labels print takes the higher value when the two conflict (more than 20 % and
 *     25 mg apart): for potassium, phosphorus and sodium a number that is too low is the dangerous
 *     mistake, so the lower one is never the one shown. Live case, 2026-12-11, 044000032029: OFF
 *     sodium 0.397 mg and potassium 0.162 mg per 100 g (a gram figure stored with the milligram
 *     unit) against USDA's 382 mg and 147 mg;
 *   - the second label's macros are dropped again when the merged protein + carbs + fat exceed the limit.
 * When they disagree, the second label is likely another product and nothing is taken from it. But a
 * primary mineral that is less than half the second's (and 25 mg under it) is then in doubt too: it
 * becomes unknown, which a lower layer may estimate, and is never shown as an exact low value.
 * Energy and macros the primary prints are never changed.
 */
export function mergeLabelLayers(primary: BarcodePer100g, secondary: BarcodePer100g): BarcodePer100g {
  const first = capPer100g(primary);
  const second = capPer100g(secondary);
  const agree = labelsAgree(first, second);
  const out = { ...first };
  if (agree) for (const key of PER100G_KEYS) if (out[key] === null) out[key] = second[key];
  for (const key of MINERAL_KEYS) {
    const a = first[key];
    const b = second[key];
    if (a === null || b === null || b - a < MINERAL_CONFLICT_MIN_MG) continue;
    if (agree && b > MINERAL_CONFLICT_RATIO * a) out[key] = b;
    if (!agree && b > MINERAL_DOUBT_RATIO * a) out[key] = null;
  }
  const sum = MACRO_KEYS.reduce((total, key) => total + (out[key] ?? 0), 0);
  if (sum > MACRO_SUM_MAX_G) for (const key of MACRO_KEYS) out[key] = first[key];
  return out;
}

/**
 * Sources for a merged label: a value the primary printed is "label"; one that came from the second
 * label is "label", or "label_dv" when the second worked it out from the % Daily Value.
 */
function sourcedLabel(
  merged: BarcodePer100g,
  primary: BarcodePer100g,
  fromDailyValue: readonly Per100gKey[]
): SourcedPer100g {
  const out = {} as SourcedPer100g;
  for (const key of PER100G_KEYS) {
    const source: NutrientSource = merged[key] !== primary[key] && fromDailyValue.includes(key) ? "label_dv" : "label";
    out[key] = sourced(merged[key], source);
  }
  return out;
}

const NO_LABEL: BarcodePer100g = Object.freeze({
  kcal: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  potassium_mg: null,
  phosphorus_mg: null,
  sodium_mg: null,
  calcium_mg: null,
  magnesium_mg: null,
});

function servingGrams(quantity: unknown, unit: unknown): number | null {
  const q = amount(quantity);
  if (q === null || q === 0) return null;
  // OFF omits the unit on older products, where serving_quantity was always grams.
  const u = typeof unit === "string" ? unit.trim().toLowerCase() : "";
  return u === "" || u === "g" ? q : null;
}

function firstBrand(value: unknown): string | null {
  const all = text(value);
  if (!all) return null;
  return text(all.split(",")[0]);
}

/** Text fields are cut to this length: they are shown and sent to the model as data. */
export const MAX_TAG_TEXT_LENGTH = 80;
export const MAX_ADDITIVE_CODES = 40;

function tagList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/**
 * The most specific English category from OFF's `categories_tags` (ordered general → specific, ids
 * like "en:breakfast-cereals"), as words: "Breakfast cereals". Tags in another language are skipped;
 * null when there is no English one. Live sample 2026-12-10 (0016000275287): the last tag is
 * "en:breakfast-cereals".
 */
export function categoryOf(tags: unknown): string | null {
  const english = tagList(tags).filter((tag) => /^en:[a-z0-9-]+$/.test(tag));
  const last = english[english.length - 1];
  if (!last) return null;
  const words = last.slice(3).replace(/-+/g, " ").trim().slice(0, MAX_TAG_TEXT_LENGTH);
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}

/**
 * Additive codes from OFF's `additives_tags` ("en:e340", "en:e340iii", "en:e450i") as plain E-numbers
 * ("E340", "E450"): the sub-class suffix is dropped, so the list has no duplicates and the app's
 * phosphate pattern (whole numbers) reads it. Anything that is not an E-number tag is dropped.
 */
export function additiveCodesOf(tags: unknown): string[] {
  const out: string[] = [];
  for (const tag of tagList(tags)) {
    const match = /^en:e(\d{3,4})[a-z]{0,5}$/i.exec(tag.trim());
    if (!match) continue;
    const code = `E${match[1]}`;
    if (!out.includes(code) && out.length < MAX_ADDITIVE_CODES) out.push(code);
  }
  return out;
}

/**
 * The text the phosphate-additive check reads (`phosphateAdditiveFlag`): the ingredient list, then
 * the additive codes OFF parsed, so a phosphate OFF recognised counts even when the printed list
 * names it in a way the app's own pattern misses. Without an ingredient list only phosphate codes are
 * kept: codes can say "present", never "none listed". Empty (flag unknown) otherwise.
 */
export function additiveCheckText(product: Pick<BarcodeProduct, "ingredientsText" | "additiveCodes">): string[] {
  const ingredients = product.ingredientsText?.trim();
  if (ingredients) {
    return product.additiveCodes.length > 0 ? [ingredients, product.additiveCodes.join(", ")] : [ingredients];
  }
  // No ingredient list: the codes can only raise the flag. Without a phosphate code the answer stays
  // "unknown", never "none listed", because the app holds no list to say that from.
  const phosphate = product.additiveCodes.filter((code) => phosphateAdditiveFlag(code) === "present");
  return phosphate.length > 0 ? [phosphate.join(", ")] : [];
}

export interface LookupOptions {
  timeoutMs?: number;
  /** The scanner's barcode type ("upc_e", "ean13"…), so USDA can be asked for a UPC-E's full UPC-A. */
  symbology?: string;
  /** How long USDA may still take once OFF has answered (default `config.fdc.graceMs`). */
  usdaGraceMs?: number;
}

/** What one OFF answer holds, before the second source and the estimate layer are applied. */
interface OffProduct {
  code: string;
  name: string | null;
  brand: string | null;
  /** The printed label, capped. */
  label: BarcodePer100g;
  /** OFF's ingredient-based estimate, capped. */
  estimated: BarcodePer100g;
  servingGrams: number | null;
  ingredientsText: string | null;
  quantityText: string | null;
  category: string | null;
  additiveCodes: string[];
}

/**
 * The OFF product, with a USDA record (when there is one) combined in (`mergeLabelLayers`). A record
 * that disagrees on energy is likely another product: none of its text or serving is used either.
 */
function productFromOff(off: OffProduct, usda: FdcBrandedFood | null): BarcodeProduct {
  const merged = usda ? mergeLabelLayers(off.label, usda.per100g) : off.label;
  const per100g = withOffEstimate(sourcedLabel(merged, off.label, usda?.fromDailyValue ?? []), off.estimated);
  const same = usda !== null && labelsAgree(off.label, usda.per100g) ? usda : null;
  // USDA is credited when one of its values or fields is shown.
  let usedUsda = PER100G_KEYS.some((key) => merged[key] !== null && merged[key] !== off.label[key]);
  const fill = <T extends string | number>(mine: T | null, theirs: T | null | undefined): T | null => {
    if (mine !== null || theirs == null) return mine;
    usedUsda = true;
    return theirs;
  };
  const product = {
    code: off.code,
    name: fill(off.name, same?.name),
    brand: fill(off.brand, same?.brand),
    per100g,
    per100gAmounts: amountsOf(per100g),
    servingGrams: fill(off.servingGrams, same?.servingGrams),
    ingredientsText: fill(off.ingredientsText, same?.ingredientsText),
    quantityText: fill(off.quantityText, same?.quantityText),
    category: fill(off.category, same?.category),
    additiveCodes: off.additiveCodes,
    source: "openfoodfacts" as const,
  };
  return { ...product, dataSources: usedUsda ? ["openfoodfacts", "usda"] : ["openfoodfacts"] };
}

/** A product only USDA FoodData Central has: its label values, no estimate layer, no parsed additive codes. */
function productFromUsda(code: string, usda: FdcBrandedFood): BarcodeProduct {
  const per100g = sourcedLabel(usda.per100g, NO_LABEL, usda.fromDailyValue);
  return {
    code,
    name: usda.name,
    brand: usda.brand,
    per100g,
    per100gAmounts: amountsOf(per100g),
    servingGrams: usda.servingGrams,
    ingredientsText: usda.ingredientsText,
    quantityText: usda.quantityText,
    category: usda.category,
    additiveCodes: [],
    source: "usda",
    dataSources: ["usda"],
  };
}

/** The lookup's answer if it comes within `ms`; null (and the caller cancels it) when it does not. */
function withinGrace<T>(lookup: Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void lookup.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

class BarcodeService {
  /**
   * Look up one barcode in Open Food Facts and, when a key is configured, USDA FoodData Central.
   * Resolves with the product; throws `BarcodeLookupError` when neither source has it:
   * `not_found` for HTTP 404 or `status: 0` (also for codes that are not 8–14 digits, without a request),
   * `network` for no answer, a timeout or a non-2xx, `invalid_response` for a body that is not the expected JSON.
   */
  async lookup(rawCode: string, options: LookupOptions = {}): Promise<BarcodeProduct> {
    const code = rawCode.trim();
    if (!/^\d{8,14}$/.test(code)) {
      throw new BarcodeLookupError("not_found", "Not a product barcode");
    }

    // Both at once. USDA never rejects: no record, no key and every failure are null.
    const usdaRequest = new AbortController();
    const usdaLookup = fdcBrandedService.lookup(code, {
      signal: usdaRequest.signal,
      symbology: options.symbology,
    });
    let off: OffProduct;
    try {
      off = await this.lookupOff(code, options);
    } catch (error) {
      // USDA is the only hope now: wait for it up to its own timeout.
      const usda = await usdaLookup;
      if (usda) return productFromUsda(code, usda);
      throw error;
    }
    // OFF has the product. USDA can still correct or add to it, but must not hold the result up.
    const usda = await withinGrace(usdaLookup, options.usdaGraceMs ?? config.fdc.graceMs);
    usdaRequest.abort();
    return productFromOff(off, usda);
  }

  private async lookupOff(code: string, options: LookupOptions): Promise<OffProduct> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? OFF_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`${OFF_PRODUCT_URL}/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": OFF_USER_AGENT },
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      logger.warn("Barcode lookup failed", { kind: "network" });
      throw new BarcodeLookupError("network", "Open Food Facts did not answer", { cause: error });
    }

    let body: unknown;
    try {
      if (response.status === 404) {
        throw new BarcodeLookupError("not_found", "Product not found", { status: 404 });
      }
      if (!response.ok) {
        logger.warn("Barcode lookup failed", { kind: "network", status: response.status });
        throw new BarcodeLookupError("network", "Open Food Facts answered with an error", {
          status: response.status,
        });
      }
      body = await response.json();
    } catch (error) {
      if (isBarcodeLookupError(error)) throw error;
      const name = (error as { name?: string } | null)?.name;
      if (name === "AbortError" || name === "TimeoutError") {
        throw new BarcodeLookupError("network", "Open Food Facts did not answer in time", { cause: error });
      }
      throw new BarcodeLookupError("invalid_response", "Open Food Facts sent something unreadable", {
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }

    const parsed = envelopeSchema.safeParse(body);
    if (!parsed.success) {
      throw new BarcodeLookupError("invalid_response", "Unexpected Open Food Facts response");
    }
    const { status, product } = parsed.data;
    if (Number(status) === 0) {
      throw new BarcodeLookupError("not_found", "Product not found");
    }
    if (!product) {
      throw new BarcodeLookupError("invalid_response", "Open Food Facts response has no product");
    }

    return {
      code,
      name: text(product.product_name_en) ?? text(product.product_name),
      brand: firstBrand(product.brands),
      label: mapLabelNutriments(product.nutriments),
      estimated: mapEstimatedNutriments(product.nutriments_estimated),
      servingGrams: servingGrams(product.serving_quantity, product.serving_quantity_unit),
      ingredientsText: text(product.ingredients_text_en) ?? text(product.ingredients_text),
      quantityText: text(product.quantity)?.slice(0, MAX_TAG_TEXT_LENGTH) ?? null,
      category: categoryOf(product.categories_tags),
      additiveCodes: additiveCodesOf(product.additives_tags),
    };
  }
}

const barcodeService = new BarcodeService();
export default barcodeService;
