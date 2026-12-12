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
 * have several records (older label versions); the newest `publishedDate` wins. A UPC-E scan (8
 * digits that compress a UPC-A) is expanded first (`expandUpcE`): zero-padding it gives another number.
 *
 * Units. A Branded record's `foodNutrients` are per 100 g, or per 100 ml when the label's serving is
 * a volume (`servingSizeUnit` "ml" / "MLT"), worked out by FDC from the per-serving label values
 * (`derivationCode` LCCS / LCSA / LCGA). Each row carries `nutrientId`, `unitName` and `value`; a row
 * is read only when its unit is the one the app pins, never converted:
 *   1008 Energy KCAL · 1003 Protein G · 1005 Carbohydrate G · 1004 Total fat G ·
 *   1092 Potassium MG · 1091 Phosphorus MG · 1093 Sodium MG · 1087 Calcium MG · 1090 Magnesium MG.
 * US labels must print potassium (since 2020) and almost never print phosphorus in mg, so potassium
 * is the value this source usually adds. Anything missing, negative or in another unit is null, never
 * 0, and the values pass the same physical limits as every other layer (`capPer100g`).
 * A row with `derivationCode` LCCD was worked out from the label's % Daily Value (most phosphorus and
 * magnesium rows). The label rounds that percentage, so the value is not the printed amount: its key
 * is listed in `fromDailyValue` and barcodeService shows it as an estimate.
 * A record whose rows disagree is not read at all (`mapFdcNutrients`).
 * Per-100 ml values are used as per-100 g values, as Open Food Facts' `_100g` fields already are for
 * drinks: for water-based liquids (density ≥ 1) that reads a little high per gram, never low. A
 * serving in millilitres is not a gram serving, so `servingGrams` is then null.
 *
 * Text. `description`, `brandName` / `brandOwner` are often ALL CAPS and are shown in title case;
 * `ingredients` keeps its wording (the "INGREDIENTS:" lead-in is dropped); `foodCategory` and
 * `packageWeight` are shown as given. All are cut to a fixed length: they are shown and sent to the
 * model as data.
 *
 * `lookup` never throws: no record, no key, a cancelled request and every failure are null (a failure
 * is logged with its reason). Its only caller treats them all as "USDA has nothing to add".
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

/** `derivationCode` of a row FDC calculated from the label's % Daily Value. */
export const FDC_DAILY_VALUE_DERIVATION = "LCCD";

export interface FdcBrandedFood {
  /** Description in title case; null when FDC has none. */
  name: string | null;
  brand: string | null;
  /** Per 100 g (per 100 ml when the label's serving is a volume), app units, capped; null where FDC has no usable row. */
  per100g: Per100gAmounts;
  /** The keys of `per100g` that FDC worked out from the label's % Daily Value: rounded, so not exact. */
  fromDailyValue: Per100gKey[];
  /** One label serving in grams; null when absent or given as a volume. */
  servingGrams: number | null;
  ingredientsText: string | null;
  /** Package size as given ("14.3 OZ/405 g"). */
  quantityText: string | null;
  category: string | null;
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

/**
 * A UPC-E code (8 digits: number system 0 or 1, six compressed digits, check digit) as the 12-digit
 * UPC-A it stands for. Null when the code is not 8 digits, has another number system, or the result
 * fails the UPC-A check digit (then it was not a UPC-E, and nothing is guessed).
 */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [ns, d1, d2, d3, d4, d5, d6, check] = code;
  let body: string;
  if (d6 === "0" || d6 === "1" || d6 === "2") body = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  else if (d6 === "3") body = `${d1}${d2}${d3}00000${d4}${d5}`;
  else if (d6 === "4") body = `${d1}${d2}${d3}${d4}00000${d5}`;
  else body = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  const digits = `${ns}${body}`;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) sum += Number(digits[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(check) ? `${digits}${check}` : null;
}

/** ALL-CAPS label text in title case ("CAMPBELL'S SOUP TOMATO" → "Campbell's Soup Tomato"); mixed case is kept. */
export function tidyCase(value: string): string {
  if (/\p{Ll}/u.test(value) || !/\p{Lu}/u.test(value)) return value;
  return value
    .toLowerCase()
    .replace(/(^|[\s(/&-])(\p{L})/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase());
}

/**
 * FDC `foodNutrients` rows → the app's per-100 g shape, capped, with the keys that came from a
 * % Daily Value row. Unknown ids, other units and bad values are skipped.
 * A record can carry several sets of rows (live, 00016000275287: as packaged twice and as prepared,
 * potassium 641 / 641 / 278, magnesium 700 / 154 / 37). There is no telling which set a row belongs
 * to, so when any nutrient id in the record, tracked or not, repeats with different values, none of
 * the record's numbers is read: a nutrient that appears once could be the as-prepared (lower) one.
 */
export function mapFdcNutrients(rows: unknown): { per100g: Per100gAmounts; fromDailyValue: Per100gKey[] } {
  const out = {} as Per100gAmounts;
  for (const key of PER100G_KEYS) out[key] = null;
  if (!Array.isArray(rows)) return { per100g: out, fromDailyValue: [] };
  const seen = new Map<number, number>();
  const daily = new Set<Per100gKey>();
  for (const row of rows) {
    if (!isRow(row) || typeof row.nutrientId !== "number") continue;
    const value = amount(row.value);
    if (value === null) continue;
    const earlier = seen.get(row.nutrientId);
    // Two sets of rows in one record: nothing in it can be trusted to be the food in the box.
    if (earlier !== undefined && earlier !== value) {
      for (const key of PER100G_KEYS) out[key] = null;
      return { per100g: out, fromDailyValue: [] };
    }
    seen.set(row.nutrientId, value);
    const spec = FDC_NUTRIENTS[row.nutrientId];
    if (!spec) continue;
    if (typeof row.unitName !== "string" || row.unitName.trim().toUpperCase() !== spec.unit) continue;
    out[spec.key] = value;
    if (row.derivationCode === FDC_DAILY_VALUE_DERIVATION) daily.add(spec.key);
  }
  const per100g = capPer100g(out);
  return { per100g, fromDailyValue: PER100G_KEYS.filter((key) => daily.has(key) && per100g[key] !== null) };
}

/** True for a serving given in grams ("g" / "GRM"); a volume or anything else is not a gram serving. */
function isGramUnit(value: unknown): boolean {
  const unit = typeof value === "string" ? value.trim().toLowerCase() : "";
  return unit === "g" || unit === "grm";
}

/** One FDC search hit in the app's shape. */
export function mapFdcFood(food: Row): FdcBrandedFood {
  const serving = amount(food.servingSize);
  const name = text(food.description, FDC_MAX_TEXT_LENGTH);
  const brand = text(food.brandName, FDC_MAX_TEXT_LENGTH) ?? text(food.brandOwner, FDC_MAX_TEXT_LENGTH);
  const ingredients = text(food.ingredients, FDC_MAX_INGREDIENTS_LENGTH + 20);
  return {
    name: name ? tidyCase(name) : null,
    brand: brand ? tidyCase(brand) : null,
    ...mapFdcNutrients(food.foodNutrients),
    servingGrams: isGramUnit(food.servingSizeUnit) && serving !== null && serving > 0 ? serving : null,
    ingredientsText: ingredients
      ? text(ingredients.replace(/^ingredients\s*:\s*/i, ""), FDC_MAX_INGREDIENTS_LENGTH)
      : null,
    quantityText: text(food.packageWeight, FDC_MAX_TEXT_LENGTH),
    category: text(food.foodCategory, FDC_MAX_TEXT_LENGTH),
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
  /** Aborting it cancels the request (the caller no longer needs the answer); the lookup then resolves null. */
  signal?: AbortSignal;
  /** The scanner's barcode type ("upc_e", "ean8"…): an 8-digit "upc_e" code is expanded to its UPC-A. */
  symbology?: string;
}

class FdcBrandedService {
  /** False when the build carries no api.data.gov key: the USDA layer is then skipped. */
  isConfigured(): boolean {
    return typeof config.fdc.apiKey === "string" && config.fdc.apiKey.trim() !== "";
  }

  /**
   * Look up one barcode. Resolves with the product, or null when FDC has no Branded record for it,
   * when no key is configured or the code is not 8–14 digits (no request), when the caller cancelled,
   * and on any failure (no answer, a timeout, a non-2xx such as a bad key or the hourly rate limit,
   * an unreadable body). Never throws.
   */
  async lookup(rawCode: string, options: FdcLookupOptions = {}): Promise<FdcBrandedFood | null> {
    const scanned = rawCode.trim();
    if (!this.isConfigured() || !/^\d{8,14}$/.test(scanned)) return null;
    const code = (options.symbology === "upc_e" ? expandUpcE(scanned) : null) ?? scanned;
    const variants = gtinVariants(code);
    if (variants.length === 0) return null;

    const url =
      `${config.fdc.searchUrl}?query=${encodeURIComponent(variants.join(" "))}` +
      `&dataType=Branded&pageSize=${FDC_PAGE_SIZE}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? config.fdc.timeoutMs);
    const cancel = () => controller.abort();
    options.signal?.addEventListener("abort", cancel);
    // The reason and status only: the request carries the key. A cancelled request is not worth a line.
    const failed = (reason: "http" | "invalid_response" | "network", status?: number) => {
      if (!options.signal?.aborted) logger.warn("USDA barcode lookup failed", { reason, status });
      return null;
    };
    try {
      if (options.signal?.aborted) return null;
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json", "X-Api-Key": (config.fdc.apiKey as string).trim() },
        signal: controller.signal,
      });
      if (!response.ok) return failed("http", response.status);
      const parsed = envelopeSchema.safeParse(await response.json());
      if (!parsed.success) return failed("invalid_response");
      const food = pickFdcFood(parsed.data.foods, code);
      return food ? mapFdcFood(food) : null;
    } catch (error) {
      return failed(error instanceof SyntaxError ? "invalid_response" : "network");
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
    }
  }
}

const fdcBrandedService = new FdcBrandedService();
export default fdcBrandedService;
