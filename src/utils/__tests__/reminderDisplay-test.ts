import i18n from "../../i18n/i18n";
import { combineDayAndTime, formatClock, kindIcon, localeTag, scheduleCaption, timeOfDay } from "../reminderDisplay";

// 2026-10-05 is a Monday.
const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m);

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

test("time of day: before 12 morning, before 17 afternoon, then evening", () => {
  expect(timeOfDay(at(5, 0))).toBe("morning");
  expect(timeOfDay(at(5, 11, 59))).toBe("morning");
  expect(timeOfDay(at(5, 12))).toBe("afternoon");
  expect(timeOfDay(at(5, 16, 59))).toBe("afternoon");
  expect(timeOfDay(at(5, 17))).toBe("evening");
});

test("the clock is 24-hour and zero-padded", () => {
  expect(formatClock(at(5, 8, 5))).toBe("08:05");
  expect(formatClock(at(5, 20, 0))).toBe("20:00");
});

test("schedule captions follow the anchor's local weekday and day of month", () => {
  const t = i18n.t.bind(i18n);
  const iso = at(5, 9).toISOString();
  expect(scheduleCaption({ dateTime: iso, repeat: "daily" }, t, "en-US")).toBe("Every day");
  expect(scheduleCaption({ dateTime: iso, repeat: "weekly" }, t, "en-US")).toBe("Every Monday");
  expect(scheduleCaption({ dateTime: iso, repeat: "twice_weekly" }, t, "en-US")).toBe("Every Monday and Thursday");
  expect(scheduleCaption({ dateTime: iso, repeat: "biweekly" }, t, "en-US")).toBe("Every other Monday");
  expect(scheduleCaption({ dateTime: iso, repeat: "monthly" }, t, "en-US")).toBe("Every month on day 5");
  expect(scheduleCaption({ dateTime: iso, repeat: "every_other_day" }, t, "en-US")).toBe("Every other day");
  expect(scheduleCaption({ dateTime: iso, repeat: "none" }, t, "en-US")).toMatch(/^Once, Mon/);
});

test("Gujarati weekly caption reads as a locative", async () => {
  await i18n.changeLanguage("gu");
  const t = i18n.t.bind(i18n);
  expect(scheduleCaption({ dateTime: at(8, 17, 30).toISOString(), repeat: "weekly" }, t, "gu-IN")).toBe("દર ગુરુવારે");
});

test("helpers: locale tag, kind icons, combining a day and a time", () => {
  expect(localeTag("gu")).toBe("gu-IN");
  expect(localeTag("en")).toBe("en-US");
  expect(localeTag(undefined)).toBe("en-US");
  expect(kindIcon("medicine")).toBe("pill");
  expect(kindIcon("hydration")).toBe("drop");
  expect(kindIcon("labTest")).toBe("test");
  expect(kindIcon("doctor")).toBe("visit");
  expect(kindIcon("other")).toBe("bell");
  expect(combineDayAndTime(at(7, 0), at(1, 18, 45))).toEqual(at(7, 18, 45));
});
