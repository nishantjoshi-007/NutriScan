import {
  addDays,
  daysBetween,
  fromLocalDateString,
  isValidLocalDateString,
  timestampToLocalDateString,
  toLocalDateString,
} from "../date";

describe("local date helpers", () => {
  test("uses the device's calendar day, not UTC", () => {
    // 21:30 local on 2026-10-11. In New York (UTC-4) toISOString() would say 2026-10-12.
    const evening = new Date(2026, 9, 11, 21, 30);
    expect(toLocalDateString(evening)).toBe("2026-10-11");
    expect(timestampToLocalDateString(evening.getTime())).toBe("2026-10-11");
    const utcDay = evening.toISOString().split("T")[0];
    if (evening.getTimezoneOffset() > 0) {
      // Only meaningful when the test machine is west of UTC, like the family's phones.
      expect(utcDay).not.toBe("2026-10-11");
    }
  });

  test("round-trips through local midnight", () => {
    const d = fromLocalDateString("2026-03-08"); // US DST starts this day; still a plain local date
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(8);
    expect(d.getHours()).toBe(0);
    expect(toLocalDateString(d)).toBe("2026-03-08");
  });

  test("addDays and daysBetween across a DST change", () => {
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02"); // US DST ends 2026-11-01
    expect(daysBetween("2026-11-01", "2026-11-02")).toBe(1);
    expect(daysBetween("2026-10-11", "2026-10-01")).toBe(-10);
  });

  test("validation", () => {
    expect(isValidLocalDateString("2026-10-11")).toBe(true);
    expect(isValidLocalDateString("2026-13-01")).toBe(false);
    expect(isValidLocalDateString("yesterday")).toBe(false);
    expect(isValidLocalDateString(undefined)).toBe(false);
  });
});
