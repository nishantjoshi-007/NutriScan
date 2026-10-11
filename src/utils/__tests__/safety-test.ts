import {
  acidLoad,
  confidencePercent,
  dialysisFriendly,
  fluidContentPercent,
  kidneyScore,
  normalizeLevel,
  normalizeSafetyFlag,
  nutrientLevel,
  overallSafety,
} from "../safety";

describe("overallSafety: missing data is unknown, never safe", () => {
  test("no renalDiet block", () => {
    expect(overallSafety(undefined)).toBe("unknown");
    expect(overallSafety(null)).toBe("unknown");
  });

  test("renalDiet without a flag, even when suitableForKidneyDisease is true", () => {
    expect(overallSafety({ suitableForKidneyDisease: true })).toBe("unknown");
  });

  test("garbage flag", () => {
    expect(overallSafety({ overallSafetyFlag: "yes please" as never })).toBe("unknown");
  });

  test("documented flags pass through, case-insensitive", () => {
    expect(normalizeSafetyFlag("safe")).toBe("safe");
    expect(normalizeSafetyFlag(" Caution ")).toBe("caution");
    expect(normalizeSafetyFlag("AVOID")).toBe("avoid");
  });

  test("loose synonyms map conservatively", () => {
    expect(normalizeSafetyFlag("high")).toBe("avoid");
    expect(normalizeSafetyFlag("moderate")).toBe("caution");
  });
});

describe("levels", () => {
  test("missing level is unknown, not low", () => {
    expect(nutrientLevel(undefined, "potassiumLevel")).toBe("unknown");
    expect(nutrientLevel({}, "potassiumLevel")).toBe("unknown");
    expect(normalizeLevel(42)).toBe("unknown");
  });

  test("medium is accepted as moderate", () => {
    expect(normalizeLevel("medium")).toBe("moderate");
  });

  test("acid load reads kidneySpecificInfo and never defaults", () => {
    expect(acidLoad({})).toBe("unknown");
    expect(acidLoad({ kidneySpecificInfo: { acidLoad: "moderate" } as never })).toBe("moderate");
  });
});

describe("numeric fields never default", () => {
  test("confidence is hidden when unscored or out of range", () => {
    expect(confidencePercent(undefined)).toBeNull();
    expect(confidencePercent(0)).toBeNull();
    expect(confidencePercent(1.5)).toBeNull();
    expect(confidencePercent(0.87)).toBe(87);
  });

  test("fluid content", () => {
    expect(fluidContentPercent(undefined)).toBeNull();
    expect(fluidContentPercent(-1)).toBeNull();
    expect(fluidContentPercent(73.4)).toBe(73);
  });

  test("kidney score has no fallback of 8", () => {
    expect(kidneyScore(undefined)).toBeNull();
    expect(kidneyScore(0)).toBeNull();
    expect(kidneyScore(11)).toBeNull();
    expect(kidneyScore(7.6)).toBe(8);
  });

  test("dialysis friendliness is tri-state", () => {
    expect(dialysisFriendly(undefined)).toBeNull();
    expect(dialysisFriendly({ kidneySpecificInfo: { isDialysisFriendly: false } as never })).toBe(false);
  });
});
