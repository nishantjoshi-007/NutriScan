/**
 * Calendar-day helpers in the device's local timezone.
 *
 * The food log keys entries by day. `toISOString()` is UTC, so an entry logged at 21:00 in
 * New York (EDT, UTC-4) would land on the next day. Everything that needs "today" or a day
 * key goes through here; nothing else may call `toISOString().split("T")`.
 */

export type LocalDateString = string; // YYYY-MM-DD in the device timezone

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD for a Date (default now) in the device timezone. */
export function toLocalDateString(date: Date = new Date()): LocalDateString {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** YYYY-MM-DD for an epoch-ms timestamp in the device timezone. */
export function timestampToLocalDateString(timestamp: number): LocalDateString {
  return toLocalDateString(new Date(timestamp));
}

/** Local midnight for a YYYY-MM-DD key. Invalid input returns an Invalid Date. */
export function fromLocalDateString(value: LocalDateString): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function isValidLocalDateString(value: unknown): value is LocalDateString {
  if (typeof value !== "string") return false;
  const d = fromLocalDateString(value);
  // Round-trip guard: "2026-13-01" parses (rolls into 2027) but does not come back unchanged.
  return !Number.isNaN(d.getTime()) && toLocalDateString(d) === value;
}

/** Whole local days from `a` to `b` (positive when b is later). */
export function daysBetween(a: LocalDateString, b: LocalDateString): number {
  const ms = fromLocalDateString(b).getTime() - fromLocalDateString(a).getTime();
  return Math.round(ms / 86_400_000);
}

export function addDays(value: LocalDateString, days: number): LocalDateString {
  const d = fromLocalDateString(value);
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return toLocalDateString(a) === toLocalDateString(b);
}
