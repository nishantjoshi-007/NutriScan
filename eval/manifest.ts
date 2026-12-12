/**
 * Eval manifest: one JSON file (eval/manifest.json) holding every item and its ground truth.
 * Pure (no fs) so it can be unit-tested; run.ts reads the file and passes the JSON in.
 */
import { z } from "zod";
import type { FoodState } from "../src/types/analysis";
import { FoodStateSchema } from "../src/services/ai/schemas";
import { Bands, bandsFor } from "./bands";

const nonNeg = z.number().min(0);
const BandSchema = z.enum(["low", "medium", "high"]);

export const NutrientsSchema = z.object({
  potassiumMg: nonNeg,
  phosphorusMg: nonNeg,
  sodiumMg: nonNeg,
  proteinG: nonNeg,
  kcal: nonNeg,
});
export type Nutrients = z.infer<typeof NutrientsSchema>;

/** The states a typed lookup reports (`FoodState` in src/types/analysis.ts). */
export const LOOKUP_STATES = FoodStateSchema.options;

export const PhotoSchema = z.object({
  /** File name under eval/photos/ (gitignored). JPEG only: the client sends image/jpeg. */
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpe?g)$/i, "a bare .jpg/.jpeg file name inside eval/photos/"),
  /** Optional SHA-256 of the file; run.ts warns when the photo on disk differs. */
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  /** Free text, e.g. "overhead daylight", "45° kitchen light", "overhead with card". */
  view: z.string().optional(),
});

/** The nine per-100 g keys the barcode flow works with (same names as src/utils/nutrientSources.ts). */
export const PACKAGED_KEYS = [
  "kcal",
  "protein_g",
  "carbs_g",
  "fat_g",
  "potassium_mg",
  "phosphorus_mg",
  "sodium_mg",
  "calcium_mg",
  "magnesium_mg",
] as const;
export type PackagedKey = (typeof PACKAGED_KEYS)[number];
export const DEFAULT_HIDE_KEYS: readonly PackagedKey[] = ["potassium_mg", "phosphorus_mg", "magnesium_mg"];

/**
 * A packaged food for the barcode_estimate flow: the full label (truth) and which values to hide from
 * the AI layer to simulate the gaps a US label leaves.
 */
export const PackagedSchema = z.object({
  barcode: z.string().regex(/^\d{8,14}$/, "8 to 14 digits"),
  productName: z.string().min(1),
  brand: z.string().min(1).optional(),
  ingredientsText: z.string().min(1),
  /** Every key is required: this is the full label truth, per 100 g (kcal, g, mg). */
  labelPer100g: z.object({
    kcal: nonNeg,
    protein_g: nonNeg,
    carbs_g: nonNeg,
    fat_g: nonNeg,
    potassium_mg: nonNeg,
    phosphorus_mg: nonNeg,
    sodium_mg: nonNeg,
    calcium_mg: nonNeg,
    magnesium_mg: nonNeg,
  }),
  hideKeys: z
    .array(z.enum(PACKAGED_KEYS))
    .min(1)
    .default([...DEFAULT_HIDE_KEYS]),
});
export type Packaged = z.infer<typeof PackagedSchema>;

export const ItemSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "lowercase letters, digits and dashes"),
  name: z.object({ en: z.string().min(1), gu: z.string().min(1) }),
  /** Extra names that count as a correct identification (matched case-insensitively). */
  synonyms: z.array(z.string().min(1)).default([]),
  /**
   * Food-table ids (`fndds:…`, `indb:…`, `household:…`) that count as a correct recognition candidate.
   * When present, the recognize flows score candidates by id only; without it they fall back to the
   * loose name match.
   */
  foodIds: z.array(z.string().regex(/^(fndds|indb|household):\S+$/, "a food-table id")).optional(),
  /** Weighed portion in grams: what is on the plate in the photos. */
  weightG: z.number().positive(),
  /** True values, either for the whole portion or per 100 g (scaled by weightG). */
  truth: NutrientsSchema.extend({ per: z.enum(["portion", "100g"]) }),
  /**
   * Which state of the food the truth describes, for the lookup_text flow and the typed before / after
   * table: `dry` (raw, as sold dry: pulses, rice, pasta), `cooked` (the same food cooked plain) or
   * `as_eaten` (a prepared dish, or a food eaten as it is). The lookup reports one estimate per state
   * and the one with this state is scored; `weightG` is a weight of the food in this state.
   * Optional, read through `lookupStateOf` (default `as_eaten`): results written before the field
   * existed carry item snapshots without it.
   */
  lookupState: FoodStateSchema.optional(),
  /** Where the truth comes from, specific enough to re-derive it. */
  source: z.string().min(1),
  /**
   * measured_recipe: weighed ingredients + per-100 g tables + retention factors.
   * label: packaged food label. database: single-entry lookup (fruit, milk, curd).
   * restaurant_estimate: closest database entry, about ±25%; excluded from bias statistics.
   */
  truthQuality: z.enum(["measured_recipe", "label", "database", "restaurant_estimate"]),
  /** Optional hand-entered bands; when present they must match the bands computed from truth. */
  expectedBand: z
    .object({ potassium: BandSchema, phosphorus: BandSchema, sodium: BandSchema, overall: BandSchema })
    .optional(),
  /** Packaged food: runs only the barcode_estimate flow (see README). Use truthQuality "label". */
  packaged: PackagedSchema.optional(),
  photos: z.array(PhotoSchema).default([]),
  tags: z.array(z.string()).default([]),
  notes: z.string().optional(),
});
export type ManifestItem = z.infer<typeof ItemSchema>;

export const ManifestSchema = z.object({
  version: z.literal(1),
  items: z.array(ItemSchema),
});

/** A manifest item with its truth scaled to the portion and its bands computed. */
export interface ResolvedItem extends ManifestItem {
  portion: Nutrients;
  bands: Bands;
}

export function portionTruth(item: Pick<ManifestItem, "truth" | "weightG">): Nutrients {
  const { per, ...values } = item.truth;
  if (per === "portion") return values;
  const f = item.weightG / 100;
  return {
    potassiumMg: values.potassiumMg * f,
    phosphorusMg: values.phosphorusMg * f,
    sodiumMg: values.sodiumMg * f,
    proteinG: values.proteinG * f,
    kcal: values.kcal * f,
  };
}

/** The state an item's truth describes; `as_eaten` when the manifest does not say. */
export function lookupStateOf(item: Pick<ManifestItem, "lookupState">): FoodState {
  return item.lookupState ?? "as_eaten";
}

/** The truth per 100 g of the food (what a per-100 g estimate is compared with). */
export function per100Truth(item: Pick<ManifestItem, "truth" | "weightG">): Nutrients {
  const { per, ...values } = item.truth;
  if (per === "100g") return values;
  const f = 100 / item.weightG;
  return {
    potassiumMg: values.potassiumMg * f,
    phosphorusMg: values.phosphorusMg * f,
    sodiumMg: values.sodiumMg * f,
    proteinG: values.proteinG * f,
    kcal: values.kcal * f,
  };
}

export function resolveItem(item: ManifestItem): ResolvedItem {
  const portion = portionTruth(item);
  return { ...item, portion, bands: bandsFor(portion) };
}

/**
 * Parse and check the manifest JSON. Throws one Error listing every problem: schema failures,
 * duplicate ids, and hand-entered bands that disagree with the truth numbers.
 */
export function parseManifest(json: unknown): ResolvedItem[] {
  const parsed = ManifestSchema.safeParse(json);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.map(String).join(".") || "(root)"}: ${i.message}`);
    throw new Error(`eval/manifest.json is invalid:\n${lines.join("\n")}`);
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  const items = parsed.data.items.map(resolveItem);
  for (const item of items) {
    if (seen.has(item.id)) problems.push(`  ${item.id}: duplicate id`);
    seen.add(item.id);
    if (item.packaged) {
      if (item.truthQuality !== "label") problems.push(`  ${item.id}: a packaged item needs truthQuality "label"`);
      const f = item.weightG / 100;
      const label = item.packaged.labelPer100g;
      const pairs: [string, number, number][] = [
        ["potassium", item.portion.potassiumMg, label.potassium_mg * f],
        ["phosphorus", item.portion.phosphorusMg, label.phosphorus_mg * f],
        ["sodium", item.portion.sodiumMg, label.sodium_mg * f],
        ["protein", item.portion.proteinG, label.protein_g * f],
        ["kcal", item.portion.kcal, label.kcal * f],
      ];
      for (const [name, truth, fromLabel] of pairs) {
        if (Math.abs(truth - fromLabel) > Math.max(0.51, 0.02 * fromLabel)) {
          problems.push(
            `  ${item.id}: truth ${name} (${truth}) disagrees with packaged.labelPer100g scaled to ${item.weightG} g (${fromLabel})`
          );
        }
      }
    }
    if (item.expectedBand) {
      for (const key of ["potassium", "phosphorus", "sodium", "overall"] as const) {
        if (item.expectedBand[key] !== item.bands[key]) {
          problems.push(
            `  ${item.id}: expectedBand.${key} is "${item.expectedBand[key]}" but the truth numbers give "${item.bands[key]}"`
          );
        }
      }
    }
  }
  if (problems.length) throw new Error(`eval/manifest.json has problems:\n${problems.join("\n")}`);
  return items;
}
