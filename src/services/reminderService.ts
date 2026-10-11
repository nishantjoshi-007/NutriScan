import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import {
  Reminder,
  CreateReminderData,
  UpdateReminderData,
  GroupedReminders,
  getCategoryConfig,
} from "../types/reminder";
import { logger } from "../utils/logger";

const STORAGE_KEY = "@nutriscan_reminders";

// Configure notification handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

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
   * Request notification permissions
   */
  async requestPermissions(): Promise<boolean> {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== "granted") {
      return false;
    }

    // Set up Android notification channel
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("reminders", {
        name: "Health Reminders",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#4CAF50",
        sound: "default",
      });
    }

    return true;
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `reminder_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Get all reminders from storage
   */
  async getAllReminders(): Promise<Reminder[]> {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (!data) return [];
      const reminders: Reminder[] = JSON.parse(data);
      // Sort by dateTime
      return reminders.sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime());
    } catch (error) {
      logger.error("Failed to get reminders:", error);
      return [];
    }
  }

  /**
   * Get a single reminder by ID
   */
  async getReminder(id: string): Promise<Reminder | null> {
    const reminders = await this.getAllReminders();
    return reminders.find((r) => r.id === id) || null;
  }

  /**
   * Save reminders to storage
   */
  private async saveReminders(reminders: Reminder[]): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(reminders));
  }

  /**
   * Schedule a notification for a reminder
   */
  async scheduleNotification(reminder: Reminder): Promise<string | null> {
    if (!reminder.enabled) return null;

    const categoryConfig = getCategoryConfig(reminder.category);
    const triggerDate = new Date(reminder.dateTime);

    // Don't schedule if the date is in the past and not repeating
    if (triggerDate.getTime() < Date.now() && reminder.repeat === "none") {
      return null;
    }

    try {
      let trigger: Notifications.NotificationTriggerInput;

      if (reminder.repeat === "none") {
        // One-time notification
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
        };
      } else if (reminder.repeat === "daily") {
        // Daily repeating
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: triggerDate.getHours(),
          minute: triggerDate.getMinutes(),
        };
      } else if (reminder.repeat === "weekly") {
        // Weekly repeating
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: triggerDate.getDay() + 1, // 1-7 (Sunday = 1)
          hour: triggerDate.getHours(),
          minute: triggerDate.getMinutes(),
        };
      } else if (reminder.repeat === "every_other_day") {
        // Every other day - schedule next occurrence
        const now = new Date();
        let nextTrigger = new Date(triggerDate);
        while (nextTrigger.getTime() < now.getTime()) {
          nextTrigger.setDate(nextTrigger.getDate() + 2);
        }
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: nextTrigger,
        };
      } else if (reminder.repeat === "twice_weekly") {
        // Twice a week (Mon & Thu typically) - schedule next occurrence
        const now = new Date();
        let nextTrigger = new Date(triggerDate);
        // Find next Monday or Thursday
        while (nextTrigger.getTime() < now.getTime()) {
          const day = nextTrigger.getDay();
          if (day === 1) {
            // Monday -> Thursday (3 days)
            nextTrigger.setDate(nextTrigger.getDate() + 3);
          } else if (day === 4) {
            // Thursday -> Monday (4 days)
            nextTrigger.setDate(nextTrigger.getDate() + 4);
          } else {
            // Find next Monday or Thursday
            const daysUntilMon = (8 - day) % 7 || 7;
            const daysUntilThu = (11 - day) % 7 || 7;
            nextTrigger.setDate(nextTrigger.getDate() + Math.min(daysUntilMon, daysUntilThu));
          }
        }
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: nextTrigger,
        };
      } else if (reminder.repeat === "biweekly") {
        // Every 2 weeks - schedule next occurrence
        const now = new Date();
        let nextTrigger = new Date(triggerDate);
        while (nextTrigger.getTime() < now.getTime()) {
          nextTrigger.setDate(nextTrigger.getDate() + 14);
        }
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: nextTrigger,
        };
      } else {
        // Monthly - schedule for the same day each month
        const now = new Date();
        let nextTrigger = new Date(triggerDate);
        while (nextTrigger.getTime() < now.getTime()) {
          nextTrigger.setMonth(nextTrigger.getMonth() + 1);
        }
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: nextTrigger,
        };
      }

      const notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title: `${categoryConfig.icon} ${reminder.title}`,
          body: reminder.notes || "Tap to view details",
          sound: true,
          priority: Notifications.AndroidNotificationPriority.HIGH,
          data: { reminderId: reminder.id },
        },
        trigger,
      });

      return notificationId;
    } catch (error) {
      logger.error("Failed to schedule notification:", error);
      return null;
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

    const newReminder: Reminder = {
      id: this.generateId(),
      title: data.title,
      category: data.category,
      dateTime: data.dateTime,
      repeat: data.repeat,
      notes: data.notes,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };

    // Schedule notification
    const notificationId = await this.scheduleNotification(newReminder);
    if (notificationId) {
      newReminder.notificationId = notificationId;
    }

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

    // Cancel old notification if exists
    if (oldReminder.notificationId) {
      await this.cancelNotification(oldReminder.notificationId);
    }

    // Update reminder
    const updatedReminder: Reminder = {
      ...oldReminder,
      ...updates,
      updatedAt: Date.now(),
    };

    // Schedule new notification if enabled
    if (updatedReminder.enabled) {
      const notificationId = await this.scheduleNotification(updatedReminder);
      updatedReminder.notificationId = notificationId || undefined;
    } else {
      updatedReminder.notificationId = undefined;
    }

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

    // Cancel notification if exists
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
    const weekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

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
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
    const weekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

    const groups: { [key: string]: { titleKey: string; data: Reminder[] } } = {
      today: { titleKey: "reminders.groups.today", data: [] },
      tomorrow: { titleKey: "reminders.groups.tomorrow", data: [] },
      thisWeek: { titleKey: "reminders.groups.thisWeek", data: [] },
      later: { titleKey: "reminders.groups.later", data: [] },
      past: { titleKey: "reminders.groups.past", data: [] },
    };

    reminders.forEach((reminder) => {
      const reminderDate = new Date(reminder.dateTime);
      const reminderDay = new Date(reminderDate.getFullYear(), reminderDate.getMonth(), reminderDate.getDate());

      // For repeating reminders, calculate next occurrence
      if (reminder.repeat !== "none") {
        // Show in appropriate section based on next occurrence
        if (reminder.repeat === "daily") {
          groups.today.data.push(reminder);
        } else {
          // Weekly/monthly - check if it falls within this week
          const dayOfWeek = reminderDate.getDay();
          const todayDayOfWeek = now.getDay();

          if (dayOfWeek === todayDayOfWeek) {
            groups.today.data.push(reminder);
          } else {
            groups.thisWeek.data.push(reminder);
          }
        }
      } else {
        // One-time reminder
        if (reminderDay.getTime() === today.getTime()) {
          groups.today.data.push(reminder);
        } else if (reminderDay.getTime() === tomorrow.getTime()) {
          groups.tomorrow.data.push(reminder);
        } else if (reminderDay > today && reminderDay < weekFromNow) {
          groups.thisWeek.data.push(reminder);
        } else if (reminderDay >= weekFromNow) {
          groups.later.data.push(reminder);
        } else {
          groups.past.data.push(reminder);
        }
      }
    });

    // Convert to array and filter out empty groups
    const result: GroupedReminders[] = [];

    if (groups.today.data.length > 0) {
      result.push({ title: "Today", titleKey: groups.today.titleKey, data: groups.today.data });
    }
    if (groups.tomorrow.data.length > 0) {
      result.push({ title: "Tomorrow", titleKey: groups.tomorrow.titleKey, data: groups.tomorrow.data });
    }
    if (groups.thisWeek.data.length > 0) {
      result.push({ title: "This Week", titleKey: groups.thisWeek.titleKey, data: groups.thisWeek.data });
    }
    if (groups.later.data.length > 0) {
      result.push({ title: "Later", titleKey: groups.later.titleKey, data: groups.later.data });
    }
    if (groups.past.data.length > 0) {
      result.push({ title: "Past", titleKey: groups.past.titleKey, data: groups.past.data });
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

    // Cancel all notifications
    for (const reminder of reminders) {
      if (reminder.notificationId) {
        await this.cancelNotification(reminder.notificationId);
      }
    }

    await AsyncStorage.removeItem(STORAGE_KEY);
  }

  /**
   * Get reminder stats
   */
  async getStats(): Promise<{ total: number; enabled: number; today: number }> {
    const reminders = await this.getAllReminders();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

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
