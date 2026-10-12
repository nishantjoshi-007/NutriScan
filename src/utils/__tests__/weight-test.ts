import { sanitizeNumericInput, validateWeightInput } from "../weight";

describe("validateWeightInput", () => {
  test("accepts numbers and numeric strings, rounds to 0.1 g", () => {
    expect(validateWeightInput("150")).toEqual({ ok: true, grams: 150 });
    expect(validateWeightInput("12,34")).toEqual({ ok: true, grams: 12.3 });
    expect(validateWeightInput(99.99)).toEqual({ ok: true, grams: 100 });
  });

  test("rejects garbage and out-of-range values with i18n keys", () => {
    expect(validateWeightInput("")).toEqual({ ok: false, errorKey: "weight.errors.notANumber" });
    expect(validateWeightInput("abc")).toEqual({ ok: false, errorKey: "weight.errors.notANumber" });
    expect(validateWeightInput("0")).toEqual({ ok: false, errorKey: "weight.errors.tooLow" });
    expect(validateWeightInput("5001")).toEqual({ ok: false, errorKey: "weight.errors.tooHigh" });
  });
});

describe("sanitizeNumericInput", () => {
  test("strips non-numeric characters and extra decimal points", () => {
    expect(sanitizeNumericInput("12a.5")).toBe("12.5");
    expect(sanitizeNumericInput("1.2.3")).toBe("1.23");
    expect(sanitizeNumericInput("g")).toBe("");
  });
});
