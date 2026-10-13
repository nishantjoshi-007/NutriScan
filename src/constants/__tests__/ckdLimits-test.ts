import { CKD_DAILY_LIMITS } from "../ckdLimits";

describe("CKD_DAILY_LIMITS", () => {
  test("is frozen so no screen can mutate the shared defaults", () => {
    expect(Object.isFrozen(CKD_DAILY_LIMITS)).toBe(true);
  });
});
