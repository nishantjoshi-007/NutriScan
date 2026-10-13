/**
 * Text normalisation and match scoring for food search. Pure functions shared by the data build
 * (which stores `norm` and `translit_key` for every alias) and the runtime search, so both sides
 * normalise identically.
 */

/**
 * Lower-case, Latin accents stripped (é → e, ā → a), zero-width joiners removed, NFC, and anything
 * that is not a Latin letter or digit, Gujarati or Devanagari collapsed to a single space.
 * Gujarati vowel signs are kept: they are combining marks outside the Latin accent block.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[​-‍﻿]/g, "")
    .replace(/[^a-z0-9ऀ-ॿ઀-૿]+/g, " ")
    .trim();
}

const VOWELS = /[aeiou]/g;

function wordKey(word: string): string {
  let w = word
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/q/g, "k")
    .replace(/z/g, "j")
    .replace(/(.)\1+/g, "$1");
  w = w.replace(/([bcdfgjklmnprstvxy])h/g, "$1").replace(/(.)\1+/g, "$1");
  if (w.length <= 1) return w;
  const last = w[w.length - 1];
  const endsInVowel = /[aeiou]/.test(last);
  const middle = w.slice(1, endsInVowel ? -1 : undefined).replace(VOWELS, "");
  const finalClass = !endsInVowel ? "" : last === "a" || last === "o" ? "a" : last === "u" ? "u" : "i";
  return w[0] + middle + finalClass;
}

/**
 * A loose key for Gujarati and Hindi words written in Latin letters, so spelling variants meet:
 * "khichdi" / "khichadi" / "khichdee" → "kcdi", "dal" / "daal" → "dl", "chaas" / "chhaas" → "cs".
 * Doubled letters collapse, h after a consonant drops, inner vowels drop, the final vowel is kept as
 * a class (a/o, e/i, u) so "rotli" and "rotla" stay apart. Only compared against transliteration
 * aliases (lang gu-Latn): on English words it would collide ("bean" and "bun").
 * Null for text that is not plain Latin letters.
 */
export function transliterationKey(norm: string): string | null {
  if (!/^[a-z]+( [a-z]+)*$/.test(norm)) return null;
  return norm.split(" ").map(wordKey).join(" ");
}

/** Characters as SQLite's trigram tokenizer counts them: Unicode code points. */
export function codePoints(text: string): string[] {
  return Array.from(text);
}

/** Distinct 3-code-point windows of `text` (spaces included, as in the FTS5 trigram tokenizer). */
export function trigramsOf(text: string): string[] {
  const cps = codePoints(text);
  const out = new Set<string>();
  for (let i = 0; i + 3 <= cps.length; i++) out.add(cps.slice(i, i + 3).join(""));
  return [...out];
}

/** Sørensen–Dice overlap of two trigram sets, 0–1. */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigramsOf(a);
  const tb = new Set(trigramsOf(b));
  if (ta.length === 0 || tb.size === 0) return a === b ? 1 : 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return (2 * common) / (ta.length + tb.size);
}

/** An FTS5 string literal: wrapped in double quotes, inner quotes doubled, so input is never syntax. */
export function ftsPhrase(text: string): string {
  return `"${text.replace(/"/g, '""')}"`;
}

/** Every query word of 3+ code points as a quoted substring phrase, ANDed. Null when no word is long enough. */
export function ftsSubstringQuery(norm: string): string | null {
  const words = norm.split(" ").filter((w) => codePoints(w).length >= 3);
  return words.length === 0 ? null : words.map(ftsPhrase).join(" AND ");
}

/** The query's trigrams ORed: candidates for a misspelt query, ranked by bm25. */
export function ftsFuzzyQuery(norm: string): string | null {
  const grams = trigramsOf(norm).filter((g) => !g.includes(" "));
  return grams.length === 0 ? null : grams.map(ftsPhrase).join(" OR ");
}

export type MatchKind = "exact" | "prefix" | "word-prefix" | "substring" | "transliteration" | "fuzzy";

export interface AliasMatch {
  kind: MatchKind;
  /** 0–1, before the curated / language bonus. */
  score: number;
}

/** Least trigram similarity for a fuzzy match to count. */
export const FUZZY_MIN_SIMILARITY = 0.45;

/**
 * How well a normalised alias matches a normalised query, or null for no match.
 * Tiers: exact 1 · alias starts with the query 0.80–0.95 · every query word starts a word of the alias
 * 0.60–0.75 · substring 0.45–0.60 · same transliteration key 0.85 · trigram similarity ≥ 0.45 → 0.27–0.6.
 * Inside a tier, the closer the lengths the higher the score, so "roti" ranks "roti" above
 * "rotisserie chicken".
 */
export function matchAlias(
  queryNorm: string,
  aliasNorm: string,
  queryKey: string | null = null,
  aliasKey: string | null = null
): AliasMatch | null {
  if (!queryNorm || !aliasNorm) return null;
  if (aliasNorm === queryNorm) return { kind: "exact", score: 1 };
  const ratio = Math.min(1, codePoints(queryNorm).length / codePoints(aliasNorm).length);
  if (aliasNorm.startsWith(queryNorm)) return { kind: "prefix", score: 0.8 + 0.15 * ratio };
  if (queryKey !== null && aliasKey !== null && queryKey === aliasKey) return { kind: "transliteration", score: 0.85 };
  const aliasWords = aliasNorm.split(" ");
  const queryWords = queryNorm.split(" ");
  if (queryWords.every((q) => aliasWords.some((w) => w.startsWith(q)))) {
    return { kind: "word-prefix", score: 0.6 + 0.15 * ratio };
  }
  if (aliasNorm.includes(queryNorm)) return { kind: "substring", score: 0.45 + 0.15 * ratio };
  let best = trigramSimilarity(queryNorm, aliasNorm);
  for (const w of aliasWords) best = Math.max(best, trigramSimilarity(queryNorm, w));
  return best >= FUZZY_MIN_SIMILARITY ? { kind: "fuzzy", score: 0.6 * best } : null;
}
