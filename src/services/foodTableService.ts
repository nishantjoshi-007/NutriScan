/**
 * The bundled food table (D-039): every nutrition number the app shows for a known food comes from
 * here, never from the model. Read-only; built by scripts/build-food-table.ts from USDA FNDDS, INDB
 * and household recipes (data/SOURCES.md).
 *
 * - search(query): ranked candidates over English names, Gujarati script and Latin transliterations.
 * - getById(id): per-100 g nutrients in the app's units, plus household portions.
 * - scale(food, grams): the same nutrients for a portion (verdict.ts `scaleNutrients`).
 *
 * Unknown values are null and stay null through scaling, so verdict.ts reports "unknown", never low.
 * Reads throw on failure (D-037); the screen decides what to show.
 */
import {
  FOOD_SCHEMA_VERSION,
  NUTRIENT_KEYS,
  type AliasKind,
  type AliasLang,
  type DataQuality,
  type FoodSource,
  type Nutrients,
} from "./db/foodSchema";
import { openBundledFoodDatabase } from "./db/expoSqlite";
import {
  codePoints,
  ftsFuzzyQuery,
  ftsSubstringQuery,
  matchAlias,
  normalizeSearchText,
  transliterationKey,
  type MatchKind,
} from "./db/searchText";
import type { SqlDatabase } from "./db/types";
import { scaleNutrients, type DayAmounts, type ServingAmounts } from "../utils/verdict";

export type { Nutrients, NutrientKey, FoodSource, DataQuality } from "./db/foodSchema";

export interface Portion {
  labelEn: string;
  labelGu: string | null;
  grams: number;
}

export interface Food {
  id: string;
  nameEn: string;
  nameGu: string | null;
  source: FoodSource;
  sourceId: string;
  licence: string;
  category: string | null;
  dataQuality: DataQuality;
  /** Per 100 g as eaten, app units; null = unknown. */
  per100g: Nutrients;
  portions: Portion[];
}

export interface ScaledFood {
  food: Food;
  /** Null when the grams are not a usable amount (then every nutrient is null too). */
  grams: number | null;
  nutrients: Nutrients;
}

export interface SearchCandidate {
  id: string;
  nameEn: string;
  nameGu: string | null;
  source: FoodSource;
  dataQuality: DataQuality;
  /** The alias that matched, as written (English, Gujarati or transliteration). */
  matchedAlias: string;
  matchKind: MatchKind;
  /** 0–1; only meaningful for ordering. */
  score: number;
}

export interface SearchOptions {
  /** The app language: aliases in it (and, for Gujarati, transliterations) get a small boost. */
  lang?: "en" | "gu";
  limit?: number;
}

export interface SourceAttribution {
  source: FoodSource;
  name: string;
  version: string;
  licence: string;
  attribution: string;
  url: string;
  note: string | null;
}

interface AliasRow {
  food_id: string;
  alias: string;
  norm: string;
  translit_key: string | null;
  lang: AliasLang;
  kind: AliasKind;
}

type FoodRow = {
  id: string;
  name_en: string;
  name_gu: string | null;
  source: FoodSource;
  source_id: string;
  licence: string;
  category: string | null;
  data_quality: DataQuality;
} & Record<string, unknown>;

export const DEFAULT_SEARCH_LIMIT = 20;
/** Upper bound on alias rows scored per query, per strategy. */
const CANDIDATE_ROWS = 300;
const CURATED_BONUS = 0.03;
const LANGUAGE_BONUS = 0.02;

const ALIAS_COLUMNS = "a.food_id, a.alias, a.norm, a.translit_key, a.lang, a.kind";

/** A table value as a nutrient amount: a finite number ≥ 0, else null. Never 0 for missing. */
function toAmount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function rowToNutrients(row: Record<string, unknown>): Nutrients {
  const out = {} as Nutrients;
  for (const key of NUTRIENT_KEYS) out[key] = toAmount(row[key]);
  return out;
}

/** K, P and Na in the shape verdict.ts `servingVerdict` / `recommendedPortionGrams` take. */
export function servingAmountsOf(n: Nutrients): ServingAmounts {
  return { potassium_mg: n.potassium_mg, phosphorus_mg: n.phosphorus_mg, sodium_mg: n.sodium_mg };
}

/** The five daily-limit amounts in the shape verdict.ts `fitsUsualDay` takes. */
export function dayAmountsOf(n: Nutrients): DayAmounts {
  return {
    calories: n.kcal,
    potassium_mg: n.potassium_mg,
    phosphorus_mg: n.phosphorus_mg,
    sodium_mg: n.sodium_mg,
    protein_g: n.protein_g,
  };
}

export class FoodTableService {
  private dbPromise: Promise<SqlDatabase> | null = null;

  constructor(private readonly open: () => Promise<SqlDatabase>) {}

  /** Opens once; a failed open is not cached, so the next call retries. */
  private db(): Promise<SqlDatabase> {
    if (!this.dbPromise) {
      const opening = this.open().then(async (db) => {
        const row = await db.getFirst<{ value: string }>("SELECT value FROM meta WHERE key = 'schemaVersion'");
        if (row?.value !== FOOD_SCHEMA_VERSION) {
          throw new Error(`Food table schema ${row?.value ?? "missing"}, expected ${FOOD_SCHEMA_VERSION}`);
        }
        return db;
      });
      this.dbPromise = opening;
      opening.catch(() => {
        if (this.dbPromise === opening) this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  /**
   * Ranked candidates for free text in English, Gujarati script or transliteration.
   *
   * Candidate rows come from the alias table: a trigram FTS5 substring query (every query word of 3+
   * characters), the transliteration key (spelling variants of Gujarati words in Latin letters), a
   * prefix range on the normalised alias for 1–2 character queries, and, only when none of those gave
   * an exact or transliteration match, the query's trigrams ORed (misspellings). Each row is scored by
   * `matchAlias` and the best alias per food wins. Ties go to the shorter name.
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchCandidate[]> {
    const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_SEARCH_LIMIT, 100));
    const norm = normalizeSearchText(query);
    if (!norm) return [];
    const db = await this.db();
    const queryKey = transliterationKey(norm);

    const rows: AliasRow[] = [];
    const substring = ftsSubstringQuery(norm);
    if (substring) {
      rows.push(
        ...(await db.getAll<AliasRow>(
          `SELECT ${ALIAS_COLUMNS} FROM aliases_fts JOIN aliases a ON a.id = aliases_fts.rowid
           WHERE aliases_fts MATCH ? ORDER BY aliases_fts.rank LIMIT ${CANDIDATE_ROWS}`,
          [substring]
        ))
      );
    }
    if (codePoints(norm).length < 3 || !substring) {
      // Too short for a trigram: prefix range on the normalised alias (uses the aliases_norm index).
      rows.push(
        ...(await db.getAll<AliasRow>(
          `SELECT ${ALIAS_COLUMNS} FROM aliases a WHERE a.norm >= ? AND a.norm < ? LIMIT ${CANDIDATE_ROWS}`,
          [norm, `${norm}\uffff`]
        ))
      );
    }
    if (queryKey) {
      rows.push(
        ...(await db.getAll<AliasRow>(`SELECT ${ALIAS_COLUMNS} FROM aliases a WHERE a.translit_key = ? LIMIT 50`, [
          queryKey,
        ]))
      );
    }
    const best = new Map<string, { row: AliasRow; kind: MatchKind; score: number }>();
    const score = (candidates: AliasRow[]) => {
      for (const row of candidates) {
        // The transliteration key is only trusted on transliteration aliases (see transliterationKey).
        const match = matchAlias(norm, row.norm, queryKey, row.lang === "gu-Latn" ? row.translit_key : null);
        if (!match) continue;
        let value = match.score;
        if (row.kind !== "name") value += CURATED_BONUS;
        if (options.lang === "gu" ? row.lang !== "en" : row.lang === "en") value += LANGUAGE_BONUS;
        const prev = best.get(row.food_id);
        if (!prev || value > prev.score) best.set(row.food_id, { row, kind: match.kind, score: Math.min(1, value) });
      }
    };
    score(rows);

    // Misspellings: only when nothing matched exactly or by transliteration and the list is short,
    // so a correct query is not padded with look-alikes.
    const strong = [...best.values()].some((b) => b.kind === "exact" || b.kind === "transliteration");
    const fuzzy = ftsFuzzyQuery(norm);
    if (fuzzy && !strong && best.size < limit) {
      score(
        await db.getAll<AliasRow>(
          `SELECT ${ALIAS_COLUMNS} FROM aliases_fts JOIN aliases a ON a.id = aliases_fts.rowid
           WHERE aliases_fts MATCH ? ORDER BY aliases_fts.rank LIMIT ${CANDIDATE_ROWS}`,
          [fuzzy]
        )
      );
    }
    if (best.size === 0) return [];

    // Names only for the strongest candidates; the final order also breaks ties by name length.
    const ids = [...best.entries()]
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, Math.max(limit * 3, 60))
      .map(([id]) => id);
    const foods = await db.getAll<Pick<FoodRow, "id" | "name_en" | "name_gu" | "source" | "data_quality">>(
      `SELECT id, name_en, name_gu, source, data_quality FROM foods WHERE id IN (${ids.map(() => "?").join(", ")})`,
      ids
    );
    return foods
      .map((f) => {
        const hit = best.get(f.id)!;
        return {
          id: f.id,
          nameEn: f.name_en,
          nameGu: f.name_gu,
          source: f.source,
          dataQuality: f.data_quality,
          matchedAlias: hit.row.alias,
          matchKind: hit.kind,
          score: hit.score,
        };
      })
      .sort((a, b) => b.score - a.score || a.nameEn.length - b.nameEn.length || a.nameEn.localeCompare(b.nameEn))
      .slice(0, limit);
  }

  /** One food with per-100 g nutrients and portions, or null when the id is not in the table. */
  async getById(id: string): Promise<Food | null> {
    const db = await this.db();
    const row = await db.getFirst<FoodRow>("SELECT * FROM foods WHERE id = ?", [id]);
    if (!row) return null;
    const portions = await db.getAll<{ label_en: string; label_gu: string | null; grams: number }>(
      "SELECT label_en, label_gu, grams FROM portions WHERE food_id = ? ORDER BY sort",
      [id]
    );
    return {
      id: row.id,
      nameEn: row.name_en,
      nameGu: row.name_gu,
      source: row.source,
      sourceId: row.source_id,
      licence: row.licence,
      category: row.category,
      dataQuality: row.data_quality,
      per100g: rowToNutrients(row),
      portions: portions.map((p) => ({ labelEn: p.label_en, labelGu: p.label_gu, grams: p.grams })),
    };
  }

  /** Nutrients for `grams` of the food. Unknown stays null; unusable grams make every value null. */
  scale(food: Food, grams: number | null | undefined): ScaledFood {
    const usable = typeof grams === "number" && Number.isFinite(grams) && grams >= 0 ? grams : null;
    return { food, grams: usable, nutrients: scaleNutrients(food.per100g, grams) };
  }

  /** The table's data version (also in its file name). */
  async dataVersion(): Promise<string> {
    const db = await this.db();
    const row = await db.getFirst<{ value: string }>("SELECT value FROM meta WHERE key = 'dataVersion'");
    if (!row) throw new Error("Food table has no dataVersion");
    return row.value;
  }

  /** One entry per source used in the table, for the settings screen's attribution list. */
  async attribution(): Promise<SourceAttribution[]> {
    const db = await this.db();
    return db.getAll<SourceAttribution>(
      `SELECT source, name, version, licence, attribution, url, note FROM sources
       ORDER BY CASE source WHEN 'household' THEN 0 WHEN 'fndds' THEN 1 ELSE 2 END`
    );
  }
}

export default new FoodTableService(openBundledFoodDatabase);
