import { CKD_DAILY_LIMITS, percentOfLimit } from "../ckdLimits";

describe("CKD_DAILY_LIMITS", () => {
  test("is frozen so no screen can mutate the shared defaults", () => {
    expect(Object.isFrozen(CKD_DAILY_LIMITS)).toBe(true);
  });

  test("percentOfLimit clamps and rejects unusable input", () => {
    expect(percentOfLimit(1000, 2000)).toBe(50);
    expect(percentOfLimit(5000, 2000)).toBe(100);
    expect(percentOfLimit(undefined, 2000)).toBeNull();
    expect(percentOfLimit(Number.NaN, 2000)).toBeNull();
    expect(percentOfLimit(10, 0)).toBeNull();
  });
});
