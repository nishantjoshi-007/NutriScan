/**
 * Packaged-food lookup by barcode against USDA FoodData Central (FDC) Branded Foods, read-only.
 * The second source behind Open Food Facts (barcodeService decides how the two combine).
 *
 * Endpoint: `GET https://api.nal.usda.gov/fdc/v1/foods/search?query=<codes>&dataType=Branded&pageSize=10`
 * with the free api.data.gov key in the `X-Api-Key` header (never in the URL, so it stays out of
 * logs). Without a key (`EXPO_PUBLIC_DATA_GOV_API` unset) the service is off: `lookup` resolves null
 * without a request. Everything below was read from live responses on 2026-12-11.
 *
 * Barcode forms. FDC stores `gtinUpc` as the data provider sent it: "044000032029" (12-digit UPC-A)
 * on one record, "00051000273482" (14-digit GTIN) on another, and the search only matches the stored
 * string. So one request asks for every zero-padded form of the scanned code (as scanned, 12, 13 and
 * 14 digits; the search ORs the words), and a hit counts only when its `gtinUpc`, leading zeros
 * dropped, equals the scanned code's: the search is full text and can return other foods. A GTIN can
 * have several records (older label versions); the newest `publishedDate` wins.
 *
 * Units. A Branded record's `foodNutrients` are per 100 g, or per 100 ml when the label's serving is
 * a volume (`servingSizeUnit` "ml" / "MLT"), worked out by FDC from the per-serving label values
 * (`derivationCode` LCCS / LCSA). Each row carries `nutrientId`, `unitName` and `value`; a row is read
 * only when its unit is the one the app pins, never converted:
 *   1008 Energy KCAL · 1003 Protein G · 1005 Carbohydrate G · 1004 Total fat G ·
 *   1092 Potassium MG · 1091 Phosphorus MG · 1093 Sodium MG · 1087 Calcium MG · 1090 Magnesium MG.
 * US labels must print potassium (since 2020) and almost never print phosphorus, so potassium is the
 * value this source usually adds. Phosphorus, when present, is mostly worked out from the label's
 * % Daily Value (`derivationCode` LCCD), so it is rounded to the label's 5 % steps. Anything missing, negative or in another unit is null, never 0, and
 * the values pass the same physical limits as every other layer (`capPer100g`).
 * Per-100 ml values are used as per-100 g values, as Open Food Facts' `_100g` fields already are for
 * drinks: for water-based liquids (density ≥ 1) that reads a little high per gram, never low. A
 * serving in millilitres is not a gram serving, so `servingGrams` is then null.
 *
 * Text. `description`, `brandName` / `brandOwner` are often ALL CAPS and are shown in title case;
 * `ingredients` keeps its wording (the "INGREDIENTS:" lead-in is dropped); `foodCategory` and
 * `packageWeight` are shown as given. All are cut to a fixed length: they are shown and sent to the
 * model as data.
 *
 * Failures throw `FdcLookupError` (`network`, `invalid_response`); "not in FDC" is null, not an error.
 * FDC data is in the public domain (CC0 1.0).
 */
import { z } from "zod";
import { config } from "../config";
import { logger } from "../utils/logger";
import { PER100G_KEYS, capPer100g, type Per100gAmounts, type Per100gKey } from "../utils/nutrientSources";

export const FDC_PAGE_SIZE = 10;
export const FDC_MAX_TEXT_LENGTH = 80;
export const FDC_MAX_INGREDIENTS_LENGTH = 2000;

/** FDC nutrient id → the app's per-100 g key and the only unit accepted for it. */
export const FDC_NUTRIENTS: Readonly<Record<number, { key: Per100gKey; unit: "KCAL" | "G" | "MG" }>> = Object.freeze({
  1008: { key: "kcal", unit: "KCAL" },
  1003: { key: "protein_g", unit: "G" },
  1005: { key: "carbs_g", unit: "G" },
  1004: { key: "fat_g", unit: "G" },
  1092: { key: "potassium_mg", unit: "MG" },
  1091: { key: "phosphorus_mg", unit: "MG" },
  1093: { key: "sodium_mg", unit: "MG" },
  1087: { key: "calcium_mg", unit: "MG" },
  1090: { key: "magnesium_mg", unit: "MG" },
});

export interface FdcBrandedFood {
  fdcId: number | null;
  /** Description in title case; null when FDC has none. */
  name: string | null;
  brand: string | null;
  /** Per 100 g (or per 100 ml, see `perVolume`), app units, capped; null where FDC has no usable row. */
  per100g: Per100gAmounts;
  /** One label serving in grams; null when absent or given as a volume. */
  servingGrams: number | null;
  ingredientsText: string | null;
  /** Package size as given ("14.3 OZ/405 g"). */
  quantityText: string | null;
  category: string | null;
  /** True when the label's serving is a volume, so the values are per 100 ml. */
  perVolume: boolean;
}

export type FdcLookupErrorKind = "network" | "invalid_response";

export class FdcLookupError extends Error {
  readonly kind: FdcLookupErrorKind;
  readonly status?: number;

  constructor(kind: FdcLookupErrorKind, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "FdcLookupError";
    this.kind = kind;
    this.status = options.status;
  }
}

const envelopeSchema = z.looseObject({ foods: z.array(z.unknown()) });

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed === "" ? null : trimmed.slice(0, max);
}

/** A finite number ≥ 0; otherwise null (FDC sends numbers, never numeric strings). */
function amount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** The digits of a barcode without leading zeros: the form two spellings of one GTIN share. */
export function gtinCore(code: unknown): string {
  return typeof code === "string" ? code.replace(/\D/g, "").replace(/^0+/, "") : "";
}

/** Every spelling FDC may store a code under: as scanned, and zero-padded to 12, 13 and 14 digits. */
export function gtinVariants(code: string): string[] {
  const digits = code.replace(/\D/g, "");
  const core = gtinCore(digits);
  if (core === "") return [];
  const out = [digits];
  for (const length of [12, 13, 14]) {
    if (core.length > length) continue;
    const padded = core.padStart(length, "0");
    if (!out.includes(padded)) out.push(padded);
  }
  return out;
}

/** ALL-CAPS label text in title case ("CAMPBELL'S SOUP TOMATO" → "Campbell's Soup Tomato"); mixed case is kept. */
export function tidyCase(value: string): string {
  if (/\p{Ll}/u.test(value) || !/\p{Lu}/u.test(value)) return value;
  return value
    .toLowerCase()
    .replace(/(^|[\s(/&-])(\p{L})/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase());
}

/**
 * FDC `foodNutrients` rows → the app's per-100 g shape, capped. Unknown ids, other units and bad
 * values are skipped. A record can carry several rows for one nutrient (live, 00016000275287: three
 * sets, as packaged and as prepared, potassium 641 / 641 / 278 and magnesium 700 / 154 / 37): when
 * the usable rows for a nutrient do not all agree, there is no telling which is the food in the box,
 * so that nutrient is unknown.
 */
export function mapFdcNutrients(rows: unknown): Per100gAmounts {
  const out = {} as Per100gAmounts;
  for (const key of PER100G_KEYS) out[key] = null;
  if (!Array.isArray(rows)) return out;
  const conflicting = new Set<Per100gKey>();
  for (const row of rows) {
    if (!isRow(row) || typeof row.nutrientId !== "number") continue;
    const spec = FDC_NUTRIENTS[row.nutrientId];
    if (!spec || conflicting.has(spec.key)) continue;
    if (typeof row.unitName !== "string" || row.unitName.trim().toUpperCase() !== spec.unit) continue;
    const value = amount(row.value);
    if (value === null) continue;
    const seen = out[spec.key];
    if (seen === null) out[spec.key] = value;
    else if (seen !== value) conflicting.add(spec.key);
  }
  for (const key of conflicting) out[key] = null;
  return capPer100g(out);
}

function servingUnit(value: unknown): "g" | "ml" | null {
  const unit = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (unit === "g" || unit === "grm") return "g";
  if (unit === "ml" || unit === "mlt") return "ml";
  return null;
}

/** One FDC search hit in the app's shape. */
export function mapFdcFood(food: Row): FdcBrandedFood {
  const unit = servingUnit(food.servingSizeUnit);
  const serving = amount(food.servingSize);
  const name = text(food.description, FDC_MAX_TEXT_LENGTH);
  const brand = text(food.brandName, FDC_MAX_TEXT_LENGTH) ?? text(food.brandOwner, FDC_MAX_TEXT_LENGTH);
  const ingredients = text(food.ingredients, FDC_MAX_INGREDIENTS_LENGTH + 20);
  return {
    fdcId: typeof food.fdcId === "number" ? food.fdcId : null,
    name: name ? tidyCase(name) : null,
    brand: brand ? tidyCase(brand) : null,
    per100g: mapFdcNutrients(food.foodNutrients),
    servingGrams: unit === "g" && serving !== null && serving > 0 ? serving : null,
    ingredientsText: ingredients
      ? text(ingredients.replace(/^ingredients\s*:\s*/i, ""), FDC_MAX_INGREDIENTS_LENGTH)
      : null,
    quantityText: text(food.packageWeight, FDC_MAX_TEXT_LENGTH),
    category: text(food.foodCategory, FDC_MAX_TEXT_LENGTH),
    perVolume: unit === "ml",
  };
}

/**
 * The record for `code` among search hits: a Branded food whose `gtinUpc` is the same GTIN (leading
 * zeros aside), newest `publishedDate` first. Null when no hit is that product.
 */
export function pickFdcFood(foods: readonly unknown[], code: string): Row | null {
  const core = gtinCore(code);
  if (core === "") return null;
  const published = (food: Row) => (typeof food.publishedDate === "string" ? food.publishedDate : "");
  const matches = foods
    .filter(isRow)
    .filter((food) => gtinCore(food.gtinUpc) === core && (food.dataType === undefined || food.dataType === "Branded"));
  matches.sort((a, b) => published(b).localeCompare(published(a)));
  return matches[0] ?? null;
}

export interface FdcLookupOptions {
  timeoutMs?: number;
  /** Aborting it cancels the request (the caller no longer needs the answer); the lookup then rejects. */
  signal?: AbortSignal;
}

class FdcBrandedService {
  /** False when the build carries no api.data.gov key: the USDA layer is then skipped. */
  isConfigured(): boolean {
    return typeof config.fdc.apiKey === "string" && config.fdc.apiKey.trim() !== "";
  }

  /**
   * Look up one barcode. Resolves with the product, or null when FDC has no Branded record for it
   * (also when no key is configured or the code is not 8–14 digits, without a request). Throws
   * `FdcLookupError`: `network` for no answer, a timeout or a non-2xx (a bad key or the hourly rate
   * limit included), `invalid_response` for a body that is not the expected JSON.
   */
  async lookup(rawCode: string, options: FdcLookupOptions = {}): Promise<FdcBrandedFood | null> {
    const code = rawCode.trim();
    if (!this.isConfigured() || !/^\d{8,14}$/.test(code)) return null;
    const variants = gtinVariants(code);
    if (variants.length === 0) return null;

    const url =
      `${config.fdc.searchUrl}?query=${encodeURIComponent(variants.join(" "))}` +
      `&dataType=Branded&pageSize=${FDC_PAGE_SIZE}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? config.fdc.timeoutMs);
    const cancel = () => controller.abort();
    options.signal?.addEventListener("abort", cancel);
    let body: unknown;
    try {
      if (options.signal?.aborted) controller.abort();
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json", "X-Api-Key": (config.fdc.apiKey as string).trim() },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new FdcLookupError("network", "FoodData Central answered with an error", { status: response.status });
      }
      try {
        body = await response.json();
      } catch (error) {
        const name = (error as { name?: string } | null)?.name;
        if (name === "AbortError" || name === "TimeoutError") throw error;
        throw new FdcLookupError("invalid_response", "FoodData Central sent something unreadable", { cause: error });
      }
    } catch (error) {
      const failure =
        error instanceof FdcLookupError
          ? error
          : new FdcLookupError("network", "FoodData Central did not answer", { cause: error });
      // Kind and status only: the request carries the key. A cancelled request is not worth a line.
      if (!options.signal?.aborted) {
        logger.warn("USDA barcode lookup failed", { kind: failure.kind, status: failure.status });
      }
      throw failure;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
    }

    const parsed = envelopeSchema.safeParse(body);
    if (!parsed.success) {
      logger.warn("USDA barcode lookup failed", { kind: "invalid_response" });
      throw new FdcLookupError("invalid_response", "Unexpected FoodData Central response");
    }
    const food = pickFdcFood(parsed.data.foods, code);
    return food ? mapFdcFood(food) : null;
  }
}

const fdcBrandedService = new FdcBrandedService();
export default fdcBrandedService;
