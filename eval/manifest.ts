/**
 * Eval manifest: one JSON file (eval/manifest.json) holding every item and its ground truth.
 * Pure (no fs) so it can be unit-tested; run.ts reads the file and passes the JSON in.
 */
import { z } from "zod";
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
