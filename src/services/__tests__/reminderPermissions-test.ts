import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import type { Reminder } from "../../types/reminder";
import reminderService from "../reminderService";

jest.mock("expo-notifications", () => {
  let nextId = 1;
  return {
    setNotificationHandler: jest.fn(),
    scheduleNotificationAsync: jest.fn().mockImplementation(() => Promise.resolve(`notif-${nextId++}`)),
    cancelScheduledNotificationAsync: jest.fn().mockResolvedValue(undefined),
    getAllScheduledNotificationsAsync: jest.fn().mockResolvedValue([]),
    getPermissionsAsync: jest.fn(),
    requestPermissionsAsync: jest.fn(),
    setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
    SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly" },
    AndroidImportance: { HIGH: 4 },
    AndroidNotificationPriority: { HIGH: "high" },
  };
});

const KEY = "@nutriscan_reminders";
const mocked = Notifications as jest.Mocked<typeof Notifications>;

const makeReminder = (overrides: Partial<Reminder>): Reminder => ({
  id: "r1",
  title: "Pills",
  category: "medicine",
  dateTime: new Date(2026, 9, 5, 9, 0).toISOString(),
  repeat: "daily",
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

async function stored(): Promise<Reminder[]> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? JSON.parse(raw).items : [];
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

describe("getPermissionStatus", () => {
  test("reads the permission without prompting", async () => {
    mocked.getPermissionsAsync.mockResolvedValue({ status: "denied", canAskAgain: false, granted: false } as any);

    await expect(reminderService.getPermissionStatus()).resolves.toEqual({ granted: false, canAskAgain: false });
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  test("granted is reported as granted", async () => {
    mocked.getPermissionsAsync.mockResolvedValue({ status: "granted", canAskAgain: true, granted: true } as any);

    await expect(reminderService.getPermissionStatus()).resolves.toEqual({ granted: true, canAskAgain: true });
  });
});

describe("scheduleMissingNotifications", () => {
  test("schedules enabled reminders that have no notification, and only those", async () => {
    await AsyncStorage.setItem(
      KEY,
      JSON.stringify({
        schemaVersion: 1,
        items: [
          makeReminder({ id: "waiting" }),
          makeReminder({ id: "armed", notificationId: "existing" }),
          makeReminder({ id: "off", enabled: false }),
        ],
      })
    );

    await expect(reminderService.scheduleMissingNotifications()).resolves.toBe(1);

    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const items = await stored();
    expect(items.find((r) => r.id === "waiting")?.notificationId).toMatch(/^notif-/);
    expect(items.find((r) => r.id === "armed")?.notificationId).toBe("existing");
    expect(items.find((r) => r.id === "off")?.notificationId).toBeUndefined();
  });

  test("a one-off already in the past stays unscheduled and unchanged", async () => {
    const past = makeReminder({ id: "past", repeat: "none", dateTime: new Date(2020, 0, 1, 9, 0).toISOString() });
    await AsyncStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, items: [past] }));

    await expect(reminderService.scheduleMissingNotifications()).resolves.toBe(0);
    expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(await stored()).toEqual([past]);
  });
});
