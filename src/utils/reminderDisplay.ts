/**
 * Display helpers for reminders (reminders.html): time-of-day groups, the 24-hour clock, the kind
 * icon and the schedule caption. Pure, local time only; the screens pass `t` and the locale tag.
 */
import type { TFunction } from "i18next";
import type { IconName } from "../components/ui/Icon";
import type { Reminder, ReminderCategory, RepeatType } from "../types/reminder";

export type TimeOfDay = "morning" | "afternoon" | "evening";

export const TIME_OF_DAY_ORDER: readonly TimeOfDay[] = ["morning", "afternoon", "evening"];

/** Before 12:00 morning, before 17:00 afternoon, the rest evening (the prototype's `groupFor`). */
export function timeOfDay(date: Date): TimeOfDay {
  const h = date.getHours();
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "08:00": 24-hour, zero-padded, Latin digits in both languages (the prototype's `.num`). */
export function formatClock(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Minutes after local midnight, for ordering rows inside a group. */
export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** BCP-47 tag for dates and the picker, from the i18n language. */
export function localeTag(language: string | undefined): "gu-IN" | "en-US" {
  return language?.startsWith("gu") ? "gu-IN" : "en-US";
}

/** The four kinds the sheet offers first (reminders.html `.cats`), in order. */
export const PRIMARY_KINDS: readonly ReminderCategory[] = ["medicine", "hydration", "labTest", "doctor"];

const KIND_ICON: Record<ReminderCategory, IconName> = {
  medicine: "pill",
  hydration: "drop",
  labTest: "test",
  doctor: "visit",
  checkup: "test",
  exercise: "bell",
  other: "bell",
};

export function kindIcon(category: ReminderCategory): IconName {
  return KIND_ICON[category] ?? "bell";
}

/** Repeats the sheet offers, every one the service schedules (D-028), most common first. */
export const REPEAT_CHOICES: readonly RepeatType[] = [
  "daily",
  "every_other_day",
  "twice_weekly",
  "weekly",
  "biweekly",
  "monthly",
  "none",
];

function weekday(date: Date, offsetDays: number, locale: string): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays);
  return d.toLocaleDateString(locale, { weekday: "long" });
}

/** "Mon, 14 Oct" style day for one-off reminders and the date field. */
export function formatDay(date: Date, locale: string): string {
  return date.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}

/** When a reminder rings, in words: "Every day", "Every Thursday", "Once, Tue, 14 Oct". */
export function scheduleCaption(reminder: Pick<Reminder, "dateTime" | "repeat">, t: TFunction, locale: string): string {
  const anchor = new Date(reminder.dateTime);
  switch (reminder.repeat) {
    case "daily":
      return t("reminders.schedule.daily");
    case "every_other_day":
      return t("reminders.schedule.every_other_day");
    case "twice_weekly":
      return t("reminders.schedule.twice_weekly", {
        day1: weekday(anchor, 0, locale),
        day2: weekday(anchor, 3, locale),
      });
    case "weekly":
      return t("reminders.schedule.weekly", { day: weekday(anchor, 0, locale) });
    case "biweekly":
      return t("reminders.schedule.biweekly", { day: weekday(anchor, 0, locale) });
    case "monthly":
      return t("reminders.schedule.monthly", { n: anchor.getDate() });
    case "none":
    default:
      return t("reminders.schedule.none", { date: formatDay(anchor, locale) });
  }
}

/** A Date on `day`'s local calendar day at `time`'s hours and minutes (seconds zeroed). */
export function combineDayAndTime(day: Date, time: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), 0, 0);
}
