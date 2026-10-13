import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import {
  Reminder,
  CreateReminderData,
  UpdateReminderData,
  GroupedReminders,
  NotificationPermissionResult,
  isRearmedRepeat,
} from "../types/reminder";
import { defineStore, readStore, writeStore, clearStore } from "./storage";
import { logger } from "../utils/logger";
import { lightPalette } from "../theme/tokens";
import i18n from "../i18n/i18n";

/** Version 0 was a bare array of reminders; version 1 is the same items in the store envelope. */
const remindersStore = defineStore<Reminder>({
  key: "@nutriscan_reminders",
  version: 1,
  migrations: [(items) => items],
});

const ANDROID_CHANNEL_ID = "reminders";
const DAY_MS = 24 * 60 * 60 * 1000;

// Configure notification handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** A Date on the given local calendar day carrying `anchor`'s wall-clock time (DST-safe). */
function atWallClock(anchor: Date, year: number, monthIndex: number, day: number): Date {
  return new Date(
    year,
    monthIndex,
    day,
    anchor.getHours(),
    anchor.getMinutes(),
    anchor.getSeconds(),
    anchor.getMilliseconds()
  );
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Whole local days from `a`'s day to `b`'s day; negative when b is earlier. */
function localDaysBetween(a: Date, b: Date): number {
  const dayA = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const dayB = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.round((dayB - dayA) / DAY_MS);
}

/**
 * Next time strictly after `now` at which a reminder should fire, anchored on `dateTime` and keeping
 * its wall-clock time. Pure; see the `RepeatType` doc for each schedule.
 *
 * - `none`: `dateTime` if it is still in the future, otherwise null.
 * - `daily` / `weekly`: null; the OS repeating trigger handles them.
 * - `every_other_day` / `twice_weekly` / `biweekly` / `monthly`: the next occurrence.
 */
export function nextOccurrence(reminder: Pick<Reminder, "dateTime" | "repeat">, now: Date): Date | null {
  const anchor = new Date(reminder.dateTime);
  if (Number.isNaN(anchor.getTime())) return null;
  const nowMs = now.getTime();

  switch (reminder.repeat) {
    case "none":
      return anchor.getTime() > nowMs ? anchor : null;
    case "daily":
    case "weekly":
      return null;
    case "every_other_day":
    case "biweekly": {
      const step = reminder.repeat === "every_other_day" ? 2 : 14;
      if (anchor.getTime() > nowMs) return anchor;
      // Jump close to `now`, then step forward until strictly after it.
      const elapsedDays = Math.max(0, localDaysBetween(anchor, now));
      let n = Math.max(0, Math.floor(elapsedDays / step) - 1);
      for (;;) {
        const candidate = atWallClock(anchor, anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + n * step);
        if (candidate.getTime() > nowMs) return candidate;
        n += 1;
      }
    }
    case "twice_weekly": {
      if (anchor.getTime() > nowMs) return anchor;
      const elapsedDays = Math.max(0, localDaysBetween(anchor, now));
      let week = Math.max(0, Math.floor(elapsedDays / 7) - 1);
      for (;;) {
        for (const offset of [0, 3]) {
          const dayOffset = week * 7 + offset;
          const candidate = atWallClock(anchor, anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dayOffset);
          if (candidate.getTime() > nowMs) return candidate;
        }
        week += 1;
      }
    }
    case "monthly": {
      if (anchor.getTime() > nowMs) return anchor;
      const dayOfMonth = anchor.getDate();
      const elapsedMonths = (now.getFullYear() - anchor.getFullYear()) * 12 + (now.getMonth() - anchor.getMonth());
      let m = Math.max(0, elapsedMonths - 1);
      for (;;) {
        const year = anchor.getFullYear() + Math.floor((anchor.getMonth() + m) / 12);
        const monthIndex = (anchor.getMonth() + m) % 12;
        const candidate = atWallClock(anchor, year, monthIndex, Math.min(dayOfMonth, daysInMonth(year, monthIndex)));
        if (candidate.getTime() > nowMs) return candidate;
        m += 1;
      }
    }
    default:
      return null;
  }
}

class ReminderService {
  private static instance: ReminderService;

  private constructor() {}

  static getInstance(): ReminderService {
    if (!ReminderService.instance) {
      ReminderService.instance = new ReminderService();
    }
    return ReminderService.instance;
  }

  /**
   * Android 8+ requires a channel; this one carries the importance / vibration the reminders use.
   * Idempotent, so it is safe to call before every schedule.
   */
  private async ensureAndroidChannel(): Promise<void> {
    if (Platform.OS !== "android") return;
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: "Health Reminders",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      // Brand green, the same as the expo-notifications plugin colour in app.json.
      lightColor: lightPalette.accentInk,
      sound: "default",
    });
  }

  /**
   * Request notification permissions. Does not prompt again once granted. When `granted` is false and
   * `canAskAgain` is false, the OS will not show the prompt again and the user must use Settings.
   */
  async requestPermissions(): Promise<NotificationPermissionResult> {
    const existing = await Notifications.getPermissionsAsync();
    let response = existing;

    if (existing.status !== "granted") {
      response = await Notifications.requestPermissionsAsync();
    }

    const granted = response.status === "granted";
    if (granted) {
      await this.ensureAndroidChannel();
    }

    return { granted, canAskAgain: response.canAskAgain };
  }

  /**
   * Current notification permission without prompting (the Reminders list reads it on focus to show
   * the "notifications are off" notice). Throws if the OS call fails; the screen decides.
   */
  async getPermissionStatus(): Promise<NotificationPermissionResult> {
    const existing = await Notifications.getPermissionsAsync();
    return { granted: existing.status === "granted", canAskAgain: existing.canAskAgain };
  }

  /**
   * Schedule enabled reminders that have no notification yet (saved while notifications were off,
   * then allowed in Settings). Call only when permission is granted. Writes only when something was
   * scheduled; returns how many were.
   */
  async scheduleMissingNotifications(): Promise<number> {
    const reminders = await readStore(remindersStore);
    const now = new Date();
    let scheduled = 0;
    for (let i = 0; i < reminders.length; i++) {
      const reminder = reminders[i];
      if (!reminder.enabled || reminder.notificationId) continue;
      const armed = await this.arm(reminder, now);
      if (armed.notificationId) {
        reminders[i] = armed;
        scheduled += 1;
      }
    }
    if (scheduled > 0) await this.saveReminders(reminders);
    return scheduled;
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `reminder_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }

  /**
   * All reminders sorted by dateTime. Throws on storage failure: add / update / delete start from
   * this read, so an empty fallback would let the next write drop every reminder (D-037).
   */
  async getAllReminders(): Promise<Reminder[]> {
    const reminders = await readStore(remindersStore);
    return reminders.sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime());
  }

  /**
   * Get a single reminder by ID
   */
  async getReminder(id: string): Promise<Reminder | null> {
    const reminders = await this.getAllReminders();
    return reminders.find((r) => r.id === id) || null;
  }

  private async saveReminders(reminders: Reminder[]): Promise<void> {
    await writeStore(remindersStore, reminders);
  }

  /**
   * Schedule the notification for a reminder. `daily` and `weekly` use native repeating triggers;
   * everything else is a one-shot DATE trigger at `nextOccurrence(reminder, now)` and is re-armed by
   * `rescheduleRepeatingReminders`. Returns the notification id, or null when nothing was scheduled.
   */
  async scheduleNotification(reminder: Reminder, now: Date = new Date()): Promise<string | null> {
    if (!reminder.enabled) return null;

    const trigger = this.buildTrigger(reminder, now);
    if (!trigger) return null;

    try {
      await this.ensureAndroidChannel();
      return await Notifications.scheduleNotificationAsync({
        content: {
          title: reminder.title,
          body: reminder.notes || i18n.t("reminders.notificationBody"),
          sound: true,
          priority: Notifications.AndroidNotificationPriority.HIGH,
          data: { reminderId: reminder.id },
        },
        trigger,
      });
    } catch (error) {
      logger.error("Failed to schedule notification:", error);
      return null;
    }
  }

  private buildTrigger(reminder: Reminder, now: Date): Notifications.NotificationTriggerInput | null {
    const anchor = new Date(reminder.dateTime);
    if (Number.isNaN(anchor.getTime())) return null;
    const channelId = Platform.OS === "android" ? ANDROID_CHANNEL_ID : undefined;

    if (reminder.repeat === "daily") {
      return {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        channelId,
        hour: anchor.getHours(),
        minute: anchor.getMinutes(),
      };
    }
    if (reminder.repeat === "weekly") {
      return {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        channelId,
        weekday: anchor.getDay() + 1, // 1-7 (Sunday = 1)
        hour: anchor.getHours(),
        minute: anchor.getMinutes(),
      };
    }

    const next = nextOccurrence(reminder, now);
    if (!next) return null;
    return { type: Notifications.SchedulableTriggerInputTypes.DATE, channelId, date: next };
  }

  /**
   * Schedule (or clear) the notification for a reminder and return a copy carrying the resulting
   * `notificationId` / `nextTriggerAt`. Does not touch storage.
   */
  private async arm(reminder: Reminder, now: Date = new Date()): Promise<Reminder> {
    if (!reminder.enabled) {
      return { ...reminder, notificationId: undefined, nextTriggerAt: undefined };
    }
    const notificationId = await this.scheduleNotification(reminder, now);
    const isOneShot = reminder.repeat === "none" || isRearmedRepeat(reminder.repeat);
    const next = notificationId && isOneShot ? nextOccurrence(reminder, now) : null;
    return {
      ...reminder,
      notificationId: notificationId ?? undefined,
      nextTriggerAt: next ? next.toISOString() : undefined,
    };
  }

  /**
   * Re-arm enabled reminders whose repeat has no native trigger (every_other_day, twice_weekly,
   * biweekly, monthly) when their one-shot notification has fired or gone missing. Runs at app start,
   * on foreground and when a notification arrives, so it never throws. Returns how many were re-armed.
   */
  async rescheduleRepeatingReminders(): Promise<number> {
    try {
      const reminders = await readStore(remindersStore);
      const needsRearm = (r: Reminder) => r.enabled && isRearmedRepeat(r.repeat);
      if (!reminders.some(needsRearm)) return 0;

      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      const scheduledIds = new Set(scheduled.map((s) => s.identifier));
      const now = new Date();
      let rearmed = 0;

      for (let i = 0; i < reminders.length; i++) {
        const reminder = reminders[i];
        if (!needsRearm(reminder)) continue;

        const stillScheduled = reminder.notificationId ? scheduledIds.has(reminder.notificationId) : false;
        const storedNext = reminder.nextTriggerAt ? new Date(reminder.nextTriggerAt).getTime() : NaN;
        const nextIsPast = !Number.isNaN(storedNext) && storedNext <= now.getTime();
        if (stillScheduled && !nextIsPast) continue;

        if (reminder.notificationId && stillScheduled) {
          await this.cancelNotification(reminder.notificationId);
        }
        reminders[i] = await this.arm(reminder, now);
        rearmed += 1;
      }

      if (rearmed > 0) await this.saveReminders(reminders);
      return rearmed;
    } catch (error) {
      logger.warn("Failed to re-arm repeating reminders:", error);
      return 0;
    }
  }

  /**
   * Cancel a scheduled notification
   */
  async cancelNotification(notificationId: string): Promise<void> {
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch (error) {
      logger.error("Failed to cancel notification:", error);
    }
  }

  /**
   * Add a new reminder
   */
  async addReminder(data: CreateReminderData): Promise<Reminder> {
    const reminders = await this.getAllReminders();
    const now = Date.now();

    const newReminder = await this.arm({
      id: this.generateId(),
      title: data.title,
      category: data.category,
      dateTime: data.dateTime,
      repeat: data.repeat,
      notes: data.notes,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });

    reminders.push(newReminder);
    await this.saveReminders(reminders);

    return newReminder;
  }

  /**
   * Update an existing reminder
   */
  async updateReminder(id: string, updates: UpdateReminderData): Promise<Reminder | null> {
    const reminders = await this.getAllReminders();
    const index = reminders.findIndex((r) => r.id === id);

    if (index === -1) return null;

    const oldReminder = reminders[index];

    if (oldReminder.notificationId) {
      await this.cancelNotification(oldReminder.notificationId);
    }

    const updatedReminder = await this.arm({
      ...oldReminder,
      ...updates,
      updatedAt: Date.now(),
    });

    reminders[index] = updatedReminder;
    await this.saveReminders(reminders);

    return updatedReminder;
  }

  /**
   * Delete a reminder
   */
  async deleteReminder(id: string): Promise<boolean> {
    const reminders = await this.getAllReminders();
    const index = reminders.findIndex((r) => r.id === id);

    if (index === -1) return false;

    const reminder = reminders[index];

    if (reminder.notificationId) {
      await this.cancelNotification(reminder.notificationId);
    }

    reminders.splice(index, 1);
    await this.saveReminders(reminders);

    return true;
  }

  /**
   * Toggle reminder enabled/disabled
   */
  async toggleReminder(id: string): Promise<Reminder | null> {
    const reminder = await this.getReminder(id);
    if (!reminder) return null;

    return this.updateReminder(id, { enabled: !reminder.enabled });
  }

  /**
   * Get upcoming reminders (next 7 days)
   */
  async getUpcomingReminders(): Promise<Reminder[]> {
    const reminders = await this.getAllReminders();
    const now = new Date();
    const weekFromNow = new Date(now.getTime() + 7 * DAY_MS);

    return reminders.filter((r) => {
      const reminderDate = new Date(r.dateTime);
      return r.enabled && (r.repeat !== "none" || (reminderDate >= now && reminderDate <= weekFromNow));
    });
  }

  /**
   * Group reminders by date for display
   */
  groupRemindersByDate(reminders: Reminder[]): GroupedReminders[] {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getTime() + DAY_MS);
    const weekFromNow = new Date(today.getTime() + 7 * DAY_MS);

    const groups: { [key: string]: { titleKey: string; data: Reminder[] } } = {
      today: { titleKey: "reminders.groups.today", data: [] },
      tomorrow: { titleKey: "reminders.groups.tomorrow", data: [] },
      thisWeek: { titleKey: "reminders.groups.thisWeek", data: [] },
      later: { titleKey: "reminders.groups.later", data: [] },
      past: { titleKey: "reminders.groups.past", data: [] },
    };

    const bucketByDay = (reminder: Reminder, date: Date) => {
      const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      if (day.getTime() === today.getTime()) {
        groups.today.data.push(reminder);
      } else if (day.getTime() === tomorrow.getTime()) {
        groups.tomorrow.data.push(reminder);
      } else if (day > today && day < weekFromNow) {
        groups.thisWeek.data.push(reminder);
      } else if (day >= weekFromNow) {
        groups.later.data.push(reminder);
      } else {
        groups.past.data.push(reminder);
      }
    };

    reminders.forEach((reminder) => {
      const reminderDate = new Date(reminder.dateTime);

      if (reminder.repeat === "daily") {
        groups.today.data.push(reminder);
      } else if (reminder.repeat === "weekly") {
        if (reminderDate.getDay() === now.getDay()) {
          groups.today.data.push(reminder);
        } else {
          groups.thisWeek.data.push(reminder);
        }
      } else if (isRearmedRepeat(reminder.repeat)) {
        // Place by the actual next occurrence (one-shot, re-armed repeats)
        const next = nextOccurrence(reminder, now);
        bucketByDay(reminder, next ?? reminderDate);
      } else {
        bucketByDay(reminder, reminderDate);
      }
    });

    const result: GroupedReminders[] = [];

    if (groups.today.data.length > 0) {
      result.push({ titleKey: groups.today.titleKey, data: groups.today.data });
    }
    if (groups.tomorrow.data.length > 0) {
      result.push({ titleKey: groups.tomorrow.titleKey, data: groups.tomorrow.data });
    }
    if (groups.thisWeek.data.length > 0) {
      result.push({ titleKey: groups.thisWeek.titleKey, data: groups.thisWeek.data });
    }
    if (groups.later.data.length > 0) {
      result.push({ titleKey: groups.later.titleKey, data: groups.later.data });
    }
    if (groups.past.data.length > 0) {
      result.push({ titleKey: groups.past.titleKey, data: groups.past.data });
    }

    return result;
  }

  /**
   * Format time for display
   */
  formatTime(dateTime: string): string {
    const date = new Date(dateTime);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  /**
   * Format date for display
   */
  formatDate(dateTime: string): string {
    const date = new Date(dateTime);
    return date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  }

  /**
   * Format full date and time
   */
  formatDateTime(dateTime: string): string {
    const date = new Date(dateTime);
    return date.toLocaleString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  /**
   * Clear all reminders
   */
  async clearAllReminders(): Promise<void> {
    const reminders = await this.getAllReminders();

    for (const reminder of reminders) {
      if (reminder.notificationId) {
        await this.cancelNotification(reminder.notificationId);
      }
    }

    await clearStore(remindersStore);
  }

  /**
   * Get reminder stats
   */
  async getStats(): Promise<{ total: number; enabled: number; today: number }> {
    const reminders = await this.getAllReminders();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today.getTime() + DAY_MS);

    const todayReminders = reminders.filter((r) => {
      if (r.repeat === "daily") return true;
      const reminderDate = new Date(r.dateTime);
      return reminderDate >= today && reminderDate < tomorrow;
    });

    return {
      total: reminders.length,
      enabled: reminders.filter((r) => r.enabled).length,
      today: todayReminders.length,
    };
  }
}

export default ReminderService.getInstance();
