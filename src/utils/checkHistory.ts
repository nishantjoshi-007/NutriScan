/**
 * Pure helpers for the History screen (D-057): what a saved check shows (names, source, grams, time)
 * and how the list groups (by local day under week / month headings, or by dish). Dates are the
 * device's local day; weeks start on Sunday, as in history-b.html.
 */
import type { SearchHistoryItem } from "../types/searchHistory";
import { normalizeSearchText } from "../services/db/searchText";

/** How the check started, as the History row names it. */
export type CheckSource = "photo" | "typed" | "barcode" | "recipe";

/** The row's source, from the rebuild analysis or the older `searchType`; null when unknown. */
export function checkSource(item: SearchHistoryItem): CheckSource | null {
  switch (item.analysis?.source) {
    case "camera":
      return "photo";
    case "text":
      return "typed";
    case "barcode":
      return "barcode";
    case "recipe":
      return "recipe";
  }
  switch (item.searchType) {
    case "food_scan":
      return "photo";
    case "text_search":
      return "typed";
    case "barcode":
      return "barcode";
    case "recipe":
      return "recipe";
    default:
      return null;
  }
}

/** Grams of the check, or null when the stored value is not a usable number. */
export function checkGrams(item: SearchHistoryItem): number | null {
  const grams = item.analysis?.grams ?? item.weight;
  return typeof grams === "number" && Number.isFinite(grams) ? grams : null;
}

/** The name in the app language first, the other language beside it (when there is one). */
export function checkNames(item: SearchHistoryItem, gujarati: boolean): { primary: string; secondary: string | null } {
  const gu = item.analysis?.dishNameGu?.trim() || null;
  if (gujarati) return gu ? { primary: gu, secondary: item.foodName } : { primary: item.foodName, secondary: null };
  return { primary: item.foodName, secondary: gu };
}

/** Normalised query (case, accents, punctuation); "" means no filter. */
export function normalizeQuery(query: string): string {
  return normalizeSearchText(query);
}

/** True when the English or the Gujarati name contains the normalised query. */
export function matchesQuery(item: SearchHistoryItem, normQuery: string): boolean {
  if (!normQuery) return true;
  if (normalizeSearchText(item.foodName).includes(normQuery)) return true;
  const gu = item.analysis?.dishNameGu;
  return !!gu && normalizeSearchText(gu).includes(normQuery);
}

const DAY_MS = 86_400_000;

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Local calendar days between the check and `now` (0 = today). Rounded, so DST days count as one. */
export function daysAgo(timestamp: number, now: Date): number {
  return Math.round((startOfDay(now).getTime() - startOfDay(new Date(timestamp)).getTime()) / DAY_MS);
}

/** "YYYY-MM-DD" of the device's local day. */
export function localDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 24-hour "HH:MM" in local time. */
export function time24(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Week heading of a check: this week, last week (Sunday starts a week), else its month. */
export type WeekBucket = { kind: "thisWeek" } | { kind: "lastWeek" } | { kind: "month"; month: number; year: number };

export function weekBucket(timestamp: number, now: Date): WeekBucket {
  const ago = daysAgo(timestamp, now);
  const dow = now.getDay();
  if (ago <= dow) return { kind: "thisWeek" };
  if (ago <= dow + 7) return { kind: "lastWeek" };
  const d = new Date(timestamp);
  return { kind: "month", month: d.getMonth(), year: d.getFullYear() };
}

function bucketKey(bucket: WeekBucket): string {
  return bucket.kind === "month" ? `m-${bucket.year}-${bucket.month}` : bucket.kind;
}

export interface DayGroup {
  /** Local day key. */
  key: string;
  /** Any timestamp on that day (the newest check), for the heading. */
  timestamp: number;
  items: SearchHistoryItem[];
  bucket: WeekBucket;
  /** The first day under its week / month heading. */
  startsBucket: boolean;
}

/** Newest-first items into local days, each marked with its week / month heading. */
export function groupByDay(items: readonly SearchHistoryItem[], now: Date): DayGroup[] {
  const sorted = [...items].sort((a, b) => b.timestamp - a.timestamp);
  const days: DayGroup[] = [];
  let lastBucket: string | null = null;
  for (const item of sorted) {
    const key = localDayKey(item.timestamp);
    const day = days[days.length - 1];
    if (day && day.key === key) {
      day.items.push(item);
      continue;
    }
    const bucket = weekBucket(item.timestamp, now);
    const bKey = bucketKey(bucket);
    days.push({ key, timestamp: item.timestamp, items: [item], bucket, startsBucket: bKey !== lastBucket });
    lastBucket = bKey;
  }
  return days;
}

export interface DishGroup {
  /** Normalised English name. */
  key: string;
  /** Newest first; `items[0]` names the group. */
  items: SearchHistoryItem[];
}

/** Dishes by how often they were checked (ties: most recent first), each with its checks newest first. */
export function groupByDish(items: readonly SearchHistoryItem[]): DishGroup[] {
  const sorted = [...items].sort((a, b) => b.timestamp - a.timestamp);
  const groups = new Map<string, SearchHistoryItem[]>();
  for (const item of sorted) {
    const key = normalizeSearchText(item.foodName) || item.foodName;
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()]
    .map(([key, list]) => ({ key, items: list }))
    .sort((a, b) => b.items.length - a.items.length || b.items[0].timestamp - a.items[0].timestamp);
}
