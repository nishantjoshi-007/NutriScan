/**
 * Reminder category types for health-related reminders
 */
export type ReminderCategory = "medicine" | "doctor" | "labTest" | "exercise" | "hydration" | "checkup" | "other";

/**
 * Repeat frequency options for reminders.
 *
 * `daily` and `weekly` use the OS's native repeating triggers. The other repeats have no native
 * trigger, so the service schedules only the next occurrence (see `nextOccurrence`) and re-arms
 * it at app start / when a notification fires (`rescheduleRepeatingReminders`). All are anchored
 * on `dateTime` and keep its wall-clock time:
 * - `every_other_day`: anchor + 2n days
 * - `twice_weekly`: the anchor's weekday and the weekday 3 days later, every week
 *   (e.g. an anchor on Monday fires Monday and Thursday; Saturday fires Saturday and Tuesday)
 * - `biweekly`: anchor + 14n days
 * - `monthly`: same day-of-month, clamped to the month's last day (Jan 31 → Feb 28/29)
 */
export type RepeatType = "none" | "daily" | "every_other_day" | "twice_weekly" | "weekly" | "biweekly" | "monthly";

/** Repeats without a native OS trigger; they are scheduled one occurrence at a time. */
export const REARMED_REPEATS: readonly RepeatType[] = ["every_other_day", "twice_weekly", "biweekly", "monthly"];

export const isRearmedRepeat = (repeat: RepeatType): boolean => REARMED_REPEATS.includes(repeat);

/** Result of asking for notification permission. `canAskAgain` false means only Settings can fix it. */
export interface NotificationPermissionResult {
  granted: boolean;
  canAskAgain: boolean;
}

/**
 * Main reminder data structure
 */
export interface Reminder {
  id: string;
  title: string;
  category: ReminderCategory;
  dateTime: string; // ISO string
  repeat: RepeatType;
  notes?: string;
  enabled: boolean;
  notificationId?: string;
  /** ISO time of the currently scheduled one-shot trigger (re-armed repeats and `none` only). */
  nextTriggerAt?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Data for creating a new reminder (without auto-generated fields)
 */
export interface CreateReminderData {
  title: string;
  category: ReminderCategory;
  dateTime: string;
  repeat: RepeatType;
  notes?: string;
}

/**
 * Data for updating an existing reminder
 */
export interface UpdateReminderData {
  title?: string;
  category?: ReminderCategory;
  dateTime?: string;
  repeat?: RepeatType;
  notes?: string;
  enabled?: boolean;
}

/**
 * Grouped reminders by date section. `titleKey` is an i18n key (`reminders.groups.*`); the screen
 * renders `t(titleKey)`.
 */
export interface GroupedReminders {
  titleKey: string;
  data: Reminder[];
}
