import {
  amountsFromLegacy,
  analysePortion,
  bandOfStored,
  fullAmounts,
  isEstimateSource,
  numbersSourceOf,
  parseGrams,
  portionLimit,
  sourceKindOf,
  toStoredNutrition,
} from "../dishAnalysis";
import type { NutritionData } from "../../types/nutrition";

describe("dishAnalysis", () => {
  test("missing values stay null, never 0", () => {
    const n = fullAmounts({ potassium_mg: 100, sodium_mg: undefined, phosphorus_mg: -1 });
    expect(n.potassium_mg).toBe(100);
    expect(n.sodium_mg).toBeNull();
    expect(n.phosphorus_mg).toBeNull();
    expect(n.kcal).toBeNull();
  });

  test("where numbers come from decides verified / estimate / label", () => {
    expect(numbersSourceOf({ food: null, source: "barcode" })).toBe("label");
    expect(numbersSourceOf({ food: null, source: "camera" })).toBe("model");
    expect(numbersSourceOf({ food: { dataQuality: "uncurated" } as never, source: "text" })).toBe("uncurated");
    expect(sourceKindOf("label")).toBe("label");
    expect(sourceKindOf("household")).toBe("verified");
    expect(isEstimateSource("uncurated")).toBe(true);
    expect(isEstimateSource("label")).toBe(false);
  });

  test("a portion with an unknown headline value is unknown, and its stored flag is absent", () => {
    const a = analysePortion(fullAmounts({ potassium_mg: null, phosphorus_mg: 10, sodium_mg: 10 }), 100);
    expect(a.verdict.overall).toBe("unknown");
    const stored = toStoredNutrition(a);
    expect(stored.renalDiet.overallSafetyFlag).toBeUndefined();
    expect(stored.minerals.potassium).toBeNull();
  });

  test("legacy items are banded from their numbers, not their stored flag", () => {
    const legacy = {
      minerals: { potassium: 420, phosphorus: 50, sodium: 50 },
      renalDiet: { overallSafetyFlag: "safe" },
    };
    expect(bandOfStored({ nutritionData: legacy as unknown as NutritionData })).toBe("high");
    expect(bandOfStored({ nutritionData: { minerals: {} } as unknown as NutritionData })).toBe("unknown");
    expect(bandOfStored({ analysis: { band: "medium" } })).toBe("medium");
    expect(amountsFromLegacy(null).potassium_mg).toBeNull();
  });

  test("portion limits: grams, any, none, unknown", () => {
    expect(portionLimit(fullAmounts({ potassium_mg: 196, phosphorus_mg: 158, sodium_mg: 298 }), "low")).toEqual({
      kind: "grams",
      grams: 45,
    });
    expect(portionLimit(fullAmounts({ potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0 }), "low")).toEqual({
      kind: "any",
    });
    expect(portionLimit(fullAmounts({ potassium_mg: 99999, phosphorus_mg: 0, sodium_mg: 0 }), "low")).toEqual({
      kind: "none",
    });
    expect(portionLimit(fullAmounts({ potassium_mg: 10, phosphorus_mg: null, sodium_mg: 0 }), "low")).toEqual({
      kind: "unknown",
    });
  });

  test("typed grams", () => {
    expect(parseGrams("80", 5000)).toBe(80);
    expect(parseGrams("80,5", 5000)).toBe(80.5);
    expect(parseGrams("0", 5000)).toBeNull();
    expect(parseGrams("6000", 5000)).toBeNull();
    expect(parseGrams("abc", 5000)).toBeNull();
    expect(parseGrams("-5", 5000)).toBeNull();
  });
});
