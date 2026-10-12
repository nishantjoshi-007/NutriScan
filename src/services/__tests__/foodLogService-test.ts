import AsyncStorage from "@react-native-async-storage/async-storage";
import { timestampToLocalDateString, toLocalDateString } from "../../utils/date";
import foodLogService from "../foodLogService";

jest.mock("../searchHistoryService", () => ({
  __esModule: true,
  default: { getSearchHistory: jest.fn().mockResolvedValue([]) },
}));

const KEY = "@NutriScan:FoodLog";
const base = { foodName: "Rice", weight: 100, calories: 130, potassium: 35, phosphorus: 43, sodium: 1 };

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe("food log store", () => {
  test("adds, reads by local day, deletes; envelope carries schemaVersion 1", async () => {
    const today = toLocalDateString();
    const saved = await foodLogService.addFoodEntry({ ...base, date: today });
    const day = await foodLogService.getFoodLogForDate(today);
    expect(day.entries).toHaveLength(1);
    expect(day.totalNutrients.potassium).toBe(35);

    const raw = JSON.parse((await AsyncStorage.getItem(KEY)) as string);
    expect(raw.schemaVersion).toBe(1);
    expect(raw.items).toHaveLength(1);

    await foodLogService.deleteFoodEntry(saved.id);
    expect((await foodLogService.getFoodLogForDate(today)).entries).toHaveLength(0);
  });

  test("rejects a non-local-date key", async () => {
    await expect(foodLogService.addFoodEntry({ ...base, date: "2026-10-11T19:00:00.000Z" })).rejects.toThrow(
      /YYYY-MM-DD/
    );
  });

  test("storage failure propagates instead of being swallowed", async () => {
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk"));
    await expect(foodLogService.addFoodEntry({ ...base, date: toLocalDateString() })).rejects.toThrow("disk");
  });

  test("a failed read rejects and never wipes the log on the next write", async () => {
    const today = toLocalDateString();
    await foodLogService.addFoodEntry({ ...base, date: today });
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));

    await expect(foodLogService.getFoodLogForDate(today)).rejects.toThrow("disk");
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
    await expect(foodLogService.addFoodEntry({ ...base, date: today })).rejects.toThrow("disk");

    expect((await foodLogService.getFoodLogForDate(today)).entries).toHaveLength(1);
  });
});

describe("migration 0 → 1: UTC-derived dates", () => {
  test("an evening entry filed under the UTC day moves to the local day; user-chosen dates stay", async () => {
    // 21:30 local on 2026-10-11
    const evening = new Date(2026, 9, 11, 21, 30).getTime();
    const utcDay = new Date(evening).toISOString().split("T")[0];
    const localDay = timestampToLocalDateString(evening);
    const legacy = [
      { id: "a", ...base, date: utcDay, timestamp: evening }, // produced by the bug
      { id: "b", ...base, date: "2026-09-01", timestamp: evening }, // user picked a past date
    ];
    await AsyncStorage.setItem(KEY, JSON.stringify(legacy));

    const all = await foodLogService.getAllFoodLog();
    const a = all.find((e) => e.id === "a")!;
    const b = all.find((e) => e.id === "b")!;
    expect(a.date).toBe(localDay);
    expect(b.date).toBe("2026-09-01");

    const raw = JSON.parse((await AsyncStorage.getItem(KEY)) as string);
    expect(raw.schemaVersion).toBe(1);
  });

  test("corrupt JSON is parked under a backup key and the log starts empty", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    await AsyncStorage.setItem(KEY, "{not json");

    expect(await foodLogService.getAllFoodLog()).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const backup = keys.find((k) => k.startsWith(`${KEY}:corrupt:`));
    expect(backup).toBeDefined();
    expect(await AsyncStorage.getItem(backup as string)).toBe("{not json");
  });

  test("corrupt items are dropped, not crashed on", async () => {
    await AsyncStorage.setItem(
      KEY,
      JSON.stringify([{ id: "x" }, { id: "ok", ...base, date: "2026-10-01", timestamp: 1 }])
    );
    const all = await foodLogService.getAllFoodLog();
    expect(all.map((e) => e.id)).toEqual(["ok"]);
  });
});
