import type { SearchHistoryItem } from "../../types/searchHistory";
import {
  checkGrams,
  checkNames,
  checkSource,
  daysAgo,
  groupByDay,
  groupByDish,
  matchesQuery,
  normalizeQuery,
  time24,
  weekBucket,
} from "../checkHistory";

// Tue 13 Oct 2026, local. The week started on Sunday 11 Oct.
const NOW = new Date(2026, 9, 13, 12, 41);
const at = (month: number, day: number, hh = 12, mm = 0) => new Date(2026, month - 1, day, hh, mm).getTime();

function item(id: string, foodName: string, timestamp: number, extra: Partial<SearchHistoryItem> = {}) {
  return {
    id,
    foodName,
    timestamp,
    imageUri: "",
    weight: 100,
    calories: 1,
    nutritionData: {},
    ...extra,
  } as SearchHistoryItem;
}

describe("checkHistory", () => {
  test("local days, 24-hour time", () => {
    expect(daysAgo(at(10, 13, 0, 1), NOW)).toBe(0);
    expect(daysAgo(at(10, 12, 23, 59), NOW)).toBe(1);
    expect(time24(at(10, 13, 7, 5))).toBe("07:05");
    expect(time24(at(10, 13, 20, 10))).toBe("20:10");
  });

  test("weeks start on Sunday; older checks fall under their month", () => {
    expect(weekBucket(at(10, 11), NOW)).toEqual({ kind: "thisWeek" });
    expect(weekBucket(at(10, 10), NOW)).toEqual({ kind: "lastWeek" });
    expect(weekBucket(at(10, 4), NOW)).toEqual({ kind: "lastWeek" });
    expect(weekBucket(at(10, 3), NOW)).toEqual({ kind: "month", month: 9, year: 2026 });
    expect(weekBucket(at(9, 26), NOW)).toEqual({ kind: "month", month: 8, year: 2026 });
  });

  test("groupByDay: newest first, one group per local day, the first day of each heading marked", () => {
    const days = groupByDay(
      [
        item("a", "A", at(10, 13, 9)),
        item("b", "B", at(10, 13, 12)),
        item("c", "C", at(10, 10)),
        item("d", "D", at(9, 26)),
      ],
      NOW
    );
    expect(days.map((d) => [d.key, d.items.map((i) => i.id), d.startsBucket])).toEqual([
      ["2026-10-13", ["b", "a"], true],
      ["2026-10-10", ["c"], true],
      ["2026-09-26", ["d"], true],
    ]);
  });

  test("groupByDish: by frequency, ties by most recent, case and accents folded", () => {
    const groups = groupByDish([
      item("1", "Apple", at(10, 13)),
      item("2", "Toor dal", at(10, 12)),
      item("3", "toor DAL", at(10, 1)),
      item("4", "Rotli", at(10, 11)),
    ]);
    expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([
      ["toor dal", ["2", "3"]],
      ["apple", ["1"]],
      ["rotli", ["4"]],
    ]);
  });

  test("names swap in Gujarati; search matches either name", () => {
    const rotli = item("1", "Rotli", 1, {
      analysis: { foodId: "x", grams: 80, source: "camera", dishNameGu: "રોટલી", band: "medium" },
    });
    expect(checkNames(rotli, false)).toEqual({ primary: "Rotli", secondary: "રોટલી" });
    expect(checkNames(rotli, true)).toEqual({ primary: "રોટલી", secondary: "Rotli" });
    expect(checkNames(item("2", "Ritz", 1), true)).toEqual({ primary: "Ritz", secondary: null });
    expect(matchesQuery(rotli, normalizeQuery("ROT"))).toBe(true);
    expect(matchesQuery(rotli, normalizeQuery("રોટ"))).toBe(true);
    expect(matchesQuery(rotli, normalizeQuery("dal"))).toBe(false);
    expect(matchesQuery(rotli, normalizeQuery("  "))).toBe(true);
  });

  test("source and grams from the analysis or the older search type; unknown stays unknown", () => {
    expect(checkSource(item("1", "A", 1, { searchType: "food_scan" }))).toBe("photo");
    expect(checkSource(item("1", "A", 1, { searchType: "text_search" }))).toBe("typed");
    expect(checkSource(item("1", "A", 1))).toBeNull();
    expect(
      checkSource(item("1", "A", 1, { analysis: { foodId: null, grams: 16, source: "barcode", band: "unknown" } }))
    ).toBe("barcode");
    expect(checkGrams(item("1", "A", 1, { weight: Number.NaN }))).toBeNull();
    expect(checkGrams(item("1", "A", 1, { weight: 150 }))).toBe(150);
  });
});
