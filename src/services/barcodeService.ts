/**
 * Packaged-food lookup by barcode against Open Food Facts (OFF), read-only.
 *
 * Endpoint: `GET https://world.openfoodfacts.org/api/v2/product/<code>.json?fields=…`. API v2 is
 * deprecated in favour of v3 but still served; it keeps the flat `nutriments` object that v3.5
 * replaced, so this parser stays on v2 until a decision moves it (OFF change log, product schema 1003).
 * OFF asks every client to send a custom `User-Agent` of the form `AppName/Version (contact)`.
 * No USDA Branded lookup: that API needs a key.
 *
 * Units. OFF normalises every `<nutrient>_100g` value to grams, except energy (`energy-kcal_100g`
 * is kcal). So minerals are `× 1000` to mg:
 *   potassium_mg = potassium_100g × 1000, the same for phosphorus, calcium, magnesium;
 *   sodium_mg    = sodium_100g × 1000, or, when only salt is given, salt_100g / 2.5 × 1000
 *                  (salt = sodium × 2.5, the EU labelling factor OFF itself uses).
 * Anything missing or unreadable is null, never 0.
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
 * object is ignored, and a value above the physical limit per 100 g (900 kcal, 100 g, 100,000 mg)
 * is dropped, never the lookup.
 *
 * Failures throw `BarcodeLookupError` (`not_found`, `network`, `invalid_response`); the service
 * never shows UI.
 */
import { z } from "zod";
import { logger } from "../utils/logger";
import {
  PER100G_KEYS,
  amountsOf,
  fillUnknown,
  sourced,
  type Per100gAmounts,
  type SourcedPer100g,
} from "../utils/nutrientSources";

export const OFF_PRODUCT_URL = "https://world.openfoodfacts.org/api/v2/product";
/** OFF's required client identification (https://openfoodfacts.github.io/openfoodfacts-server/api/). */
export const OFF_USER_AGENT = "NutriScan/1.3.0 (private family app, Expo React Native)";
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
  "nutriments",
  "nutriments_estimated",
].join(",");

/** Salt to sodium: salt (g) = sodium (g) × 2.5. */
export const SALT_PER_SODIUM = 2.5;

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
  source: "openfoodfacts";
}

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

/** Map OFF `nutriments` (per 100 g, grams except kcal) to the app's per-100 g shape. */
export function mapNutriments(n: Record<string, unknown> | undefined): BarcodePer100g {
  const get = (key: string) => amount(n?.[`${key}_100g`]);
  const sodiumG = get("sodium");
  const saltG = get("salt");
  return {
    kcal: get("energy-kcal"),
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

/** Physical limits per 100 g (energy of pure fat, 100 g of anything, 100 g of a mineral). */
const PER_100G_MAX: Record<keyof BarcodePer100g, number> = {
  kcal: 900,
  protein_g: 100,
  carbs_g: 100,
  fat_g: 100,
  potassium_mg: 100_000,
  phosphorus_mg: 100_000,
  sodium_mg: 100_000,
  calcium_mg: 100_000,
  magnesium_mg: 100_000,
};

/**
 * OFF's ingredient-based estimate (`nutriments_estimated`) in the app's shape: the label mapping,
 * then any value beyond the physical limit dropped. Anything that is not an object maps to all null.
 */
export function mapEstimatedNutriments(block: unknown): BarcodePer100g {
  const record =
    block !== null && typeof block === "object" && !Array.isArray(block)
      ? (block as Record<string, unknown>)
      : undefined;
  const mapped = mapNutriments(record);
  for (const key of PER100G_KEYS) {
    const v = mapped[key];
    if (v !== null && v > PER_100G_MAX[key]) mapped[key] = null;
  }
  return mapped;
}

/** Label values first, then OFF's estimate in the slots the label leaves empty. */
export function combineLabelAndEstimate(label: BarcodePer100g, estimated: BarcodePer100g): SourcedPer100g {
  const fromLabel = {} as SourcedPer100g;
  for (const key of PER100G_KEYS) fromLabel[key] = sourced(label[key], "label");
  return fillUnknown(fromLabel, estimated, "off_estimate");
}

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

export interface LookupOptions {
  timeoutMs?: number;
}

class BarcodeService {
  /**
   * Look up one barcode. Resolves with the product; throws `BarcodeLookupError`:
   * `not_found` for HTTP 404 or `status: 0` (also for codes that are not 8–14 digits, without a request),
   * `network` for no answer, a timeout or a non-2xx, `invalid_response` for a body that is not the expected JSON.
   */
  async lookup(rawCode: string, options: LookupOptions = {}): Promise<BarcodeProduct> {
    const code = rawCode.trim();
    if (!/^\d{8,14}$/.test(code)) {
      throw new BarcodeLookupError("not_found", "Not a product barcode");
    }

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

    const per100g = combineLabelAndEstimate(
      mapNutriments(product.nutriments),
      mapEstimatedNutriments(product.nutriments_estimated)
    );
    return {
      code,
      name: text(product.product_name_en) ?? text(product.product_name),
      brand: firstBrand(product.brands),
      per100g,
      per100gAmounts: amountsOf(per100g),
      servingGrams: servingGrams(product.serving_quantity, product.serving_quantity_unit),
      ingredientsText: text(product.ingredients_text_en) ?? text(product.ingredients_text),
      source: "openfoodfacts",
    };
  }
}

const barcodeService = new BarcodeService();
export default barcodeService;
