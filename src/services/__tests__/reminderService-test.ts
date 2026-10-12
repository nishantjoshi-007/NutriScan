import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import type { Reminder } from "../../types/reminder";
import reminderService, { nextOccurrence } from "../reminderService";

jest.mock("expo-notifications", () => {
  let nextId = 1;
  return {
    setNotificationHandler: jest.fn(),
    scheduleNotificationAsync: jest.fn().mockImplementation(() => Promise.resolve(`notif-${nextId++}`)),
    cancelScheduledNotificationAsync: jest.fn().mockResolvedValue(undefined),
    getAllScheduledNotificationsAsync: jest.fn().mockResolvedValue([]),
    getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted", canAskAgain: true, granted: true }),
    requestPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted", canAskAgain: true, granted: true }),
    setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
    addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
    SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly" },
    AndroidImportance: { HIGH: 4 },
    AndroidNotificationPriority: { HIGH: "high" },
  };
});

const KEY = "@nutriscan_reminders";
const mocked = Notifications as jest.Mocked<typeof Notifications>;

// Local-time anchors (2026-10-05 is a Monday)
const monday0900 = new Date(2026, 9, 5, 9, 0);

const makeReminder = (overrides: Partial<Reminder> = {}): Reminder => ({
  id: "r1",
  title: "Pills",
  category: "medicine",
  dateTime: monday0900.toISOString(),
  repeat: "every_other_day",
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mocked.getAllScheduledNotificationsAsync.mockResolvedValue([]);
});

describe("nextOccurrence", () => {
  test("every_other_day: anchor 5 days ago → anchor + 6 days, same wall-clock time", () => {
    const now = new Date(2026, 9, 10, 12, 0);
    expect(nextOccurrence({ dateTime: monday0900.toISOString(), repeat: "every_other_day" }, now)).toEqual(
      new Date(2026, 9, 11, 9, 0)
    );
  });

  test("twice_weekly anchored Monday 09:00: Thursday when now is Tuesday, next Monday when now is Friday", () => {
    const r = { dateTime: monday0900.toISOString(), repeat: "twice_weekly" as const };
    expect(nextOccurrence(r, new Date(2026, 9, 6, 10, 0))).toEqual(new Date(2026, 9, 8, 9, 0));
    expect(nextOccurrence(r, new Date(2026, 9, 9, 10, 0))).toEqual(new Date(2026, 9, 12, 9, 0));
  });

  test("twice_weekly: the anchor itself when still in the future; Monday 09:00 exactly rolls to Thursday", () => {
    const r = { dateTime: monday0900.toISOString(), repeat: "twice_weekly" as const };
    expect(nextOccurrence(r, new Date(2026, 9, 1))).toEqual(monday0900);
    expect(nextOccurrence(r, monday0900)).toEqual(new Date(2026, 9, 8, 9, 0));
  });

  test("monthly anchored Jan 31, now Feb 1 → last day of February at the same time", () => {
    const jan31 = new Date(2026, 0, 31, 8, 30);
    expect(nextOccurrence({ dateTime: jan31.toISOString(), repeat: "monthly" }, new Date(2026, 1, 1))).toEqual(
      new Date(2026, 1, 28, 8, 30)
    );
    // Leap year
    expect(
      nextOccurrence({ dateTime: new Date(2028, 0, 31, 8, 30).toISOString(), repeat: "monthly" }, new Date(2028, 1, 1))
    ).toEqual(new Date(2028, 1, 29, 8, 30));
    // Back to the 31st when the month has one
    expect(nextOccurrence({ dateTime: jan31.toISOString(), repeat: "monthly" }, new Date(2026, 2, 1))).toEqual(
      new Date(2026, 2, 31, 8, 30)
    );
  });

  test("biweekly: anchor + 14n days", () => {
    expect(nextOccurrence({ dateTime: monday0900.toISOString(), repeat: "biweekly" }, new Date(2026, 9, 20))).toEqual(
      new Date(2026, 10, 2, 9, 0)
    );
    expect(
      nextOccurrence({ dateTime: monday0900.toISOString(), repeat: "biweekly" }, new Date(2026, 9, 19, 9, 0))
    ).toEqual(new Date(2026, 10, 2, 9, 0));
  });

  test("none: the date if in the future, null once past; daily/weekly are native (null)", () => {
    const r = { dateTime: monday0900.toISOString(), repeat: "none" as const };
    expect(nextOccurrence(r, new Date(2026, 9, 1))).toEqual(monday0900);
    expect(nextOccurrence(r, new Date(2026, 9, 6))).toBeNull();
    expect(nextOccurrence({ ...r, repeat: "daily" }, new Date(2026, 9, 1))).toBeNull();
    expect(nextOccurrence({ ...r, repeat: "weekly" }, new Date(2026, 9, 1))).toBeNull();
    expect(nextOccurrence({ dateTime: "garbage", repeat: "monthly" }, new Date())).toBeNull();
  });
});

describe("store", () => {
  test("addReminder writes a schemaVersion 1 envelope with the notification id and next trigger", async () => {
    const future = new Date(Date.now() + 3 * 86_400_000);
    const saved = await reminderService.addReminder({
      title: "Pills",
      category: "medicine",
      dateTime: future.toISOString(),
      repeat: "every_other_day",
    });

    const raw = JSON.parse((await AsyncStorage.getItem(KEY)) as string);
    expect(raw.schemaVersion).toBe(1);
    expect(raw.items).toHaveLength(1);
    expect(raw.items[0].notificationId).toBe(saved.notificationId);
    expect(saved.notificationId).toMatch(/^notif-/);
    expect(saved.nextTriggerAt).toBe(future.toISOString());
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mocked.scheduleNotificationAsync.mock.calls[0][0].trigger).toMatchObject({ type: "date", date: future });
  });

  test("a legacy bare array still loads and is migrated to the envelope", async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify([makeReminder({ repeat: "daily" })]));
    const all = await reminderService.getAllReminders();
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe("r1");
    expect(JSON.parse((await AsyncStorage.getItem(KEY)) as string).schemaVersion).toBe(1);
  });

  test("daily and weekly keep native repeating triggers", async () => {
    await reminderService.addReminder({
      title: "A",
      category: "other",
      dateTime: monday0900.toISOString(),
      repeat: "daily",
    });
    await reminderService.addReminder({
      title: "B",
      category: "other",
      dateTime: monday0900.toISOString(),
      repeat: "weekly",
    });
    const triggers = mocked.scheduleNotificationAsync.mock.calls.map((c) => c[0].trigger);
    expect(triggers[0]).toMatchObject({ type: "daily", hour: 9, minute: 0 });
    expect(triggers[1]).toMatchObject({ type: "weekly", weekday: 2, hour: 9, minute: 0 });
  });
});

describe("rescheduleRepeatingReminders", () => {
  test("re-arms an enabled every_other_day reminder whose id is no longer scheduled; leaves daily/disabled alone", async () => {
    const fired = makeReminder({ id: "fired", notificationId: "gone", nextTriggerAt: monday0900.toISOString() });
    const daily = makeReminder({ id: "daily", repeat: "daily", notificationId: "d1" });
    const off = makeReminder({ id: "off", enabled: false, notificationId: undefined });
    const live = makeReminder({
      id: "live",
      repeat: "biweekly",
      notificationId: "still-there",
      nextTriggerAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await AsyncStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, items: [fired, daily, off, live] }));
    mocked.getAllScheduledNotificationsAsync.mockResolvedValue([{ identifier: "still-there" } as never]);

    const count = await reminderService.rescheduleRepeatingReminders();

    expect(count).toBe(1);
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mocked.cancelScheduledNotificationAsync).not.toHaveBeenCalled();

    const items: Reminder[] = JSON.parse((await AsyncStorage.getItem(KEY)) as string).items;
    const byId = Object.fromEntries(items.map((r) => [r.id, r]));
    expect(byId.fired.notificationId).toMatch(/^notif-/);
    expect(new Date(byId.fired.nextTriggerAt as string).getTime()).toBeGreaterThan(Date.now());
    expect(byId.daily.notificationId).toBe("d1");
    expect(byId.off.notificationId).toBeUndefined();
    expect(byId.live.notificationId).toBe("still-there");
  });

  test("a stale-but-still-listed one-shot is cancelled and re-armed", async () => {
    const stale = makeReminder({ id: "stale", notificationId: "old", nextTriggerAt: monday0900.toISOString() });
    await AsyncStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, items: [stale] }));
    mocked.getAllScheduledNotificationsAsync.mockResolvedValue([{ identifier: "old" } as never]);

    expect(await reminderService.rescheduleRepeatingReminders()).toBe(1);
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledWith("old");
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  test("never throws", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await AsyncStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, items: [makeReminder()] }));
    mocked.getAllScheduledNotificationsAsync.mockRejectedValueOnce(new Error("native down"));
    await expect(reminderService.rescheduleRepeatingReminders()).resolves.toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("requestPermissions", () => {
  test("reports granted / canAskAgain and does not prompt when already granted", async () => {
    expect(await reminderService.requestPermissions()).toEqual({ granted: true, canAskAgain: true });
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();

    mocked.getPermissionsAsync.mockResolvedValueOnce({ status: "denied", canAskAgain: false } as never);
    mocked.requestPermissionsAsync.mockResolvedValueOnce({ status: "denied", canAskAgain: false } as never);
    expect(await reminderService.requestPermissions()).toEqual({ granted: false, canAskAgain: false });
  });
});
