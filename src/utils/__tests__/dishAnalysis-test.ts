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

  test("synthesised zero minerals (no flag) are unknown, never Low", () => {
    const backfilled = {
      macros: { protein: 3 },
      minerals: { potassium: 0, phosphorus: 0, sodium: 0, calcium: 0 },
      vitamins: { vitaminC: 0 },
      renalDiet: { suitableForKidneyDisease: false },
    };
    const amounts = amountsFromLegacy(backfilled as unknown as NutritionData);
    expect(amounts.potassium_mg).toBeNull();
    expect(amounts.phosphorus_mg).toBeNull();
    expect(amounts.sodium_mg).toBeNull();
    expect(amounts.calcium_mg).toBeNull();
    expect(amounts.vitamin_c_mg).toBeNull();
    expect(amounts.protein_g).toBe(3);
    expect(bandOfStored({ nutritionData: backfilled as unknown as NutritionData })).toBe("unknown");
    expect(bandOfStored({ nutritionData: { minerals: { potassium: 0, phosphorus: 0, sodium: 0 } } as never })).toBe(
      "unknown"
    );

    // With a stored flag the zeros were a real reading.
    const flagged = { ...backfilled, renalDiet: { overallSafetyFlag: "safe" } };
    expect(amountsFromLegacy(flagged as unknown as NutritionData).potassium_mg).toBe(0);
    expect(bandOfStored({ nutritionData: flagged as unknown as NutritionData })).toBe("low");
    // One non-zero headline value: the zeros are kept as they are.
    const partial = { ...backfilled, minerals: { potassium: 5, phosphorus: 0, sodium: 0 } };
    expect(amountsFromLegacy(partial as unknown as NutritionData).sodium_mg).toBe(0);
  });

  test("placeholder items from older builds (zeros, a 'caution' flag, the migration marker) are unknown", () => {
    const placeholder = {
      macros: { protein: 3 },
      minerals: { potassium: 0, phosphorus: 0, sodium: 0, calcium: 0 },
      vitamins: { vitaminC: 0 },
      renalDiet: {
        suitableForKidneyDisease: true,
        overallSafetyFlag: "caution",
        potassiumLevel: "low",
        phosphorusLevel: "low",
        sodiumLevel: "low",
        recommendation: "Migrated from older data format - detailed information may be limited",
      },
    } as unknown as NutritionData;
    // The marker alone is enough (Results gets nutritionData without the summary).
    expect(amountsFromLegacy(placeholder).potassium_mg).toBeNull();
    expect(amountsFromLegacy(placeholder).calcium_mg).toBeNull();
    expect(amountsFromLegacy(placeholder).vitamin_c_mg).toBeNull();
    expect(bandOfStored({ nutritionData: placeholder })).toBe("unknown");

    // Without the marker, a legacy summary makes the zeros placeholders whatever the flag says.
    const flaggedSummary = { ...placeholder, renalDiet: { overallSafetyFlag: "safe", recommendation: "" } };
    expect(bandOfStored({ nutritionData: flaggedSummary as never, summary: { macros: {} } })).toBe("unknown");
    expect(amountsFromLegacy(flaggedSummary as never, true).sodium_mg).toBeNull();

    // A real caution analysis with non-zero minerals keeps its numbers.
    const real = { ...placeholder, minerals: { potassium: 420, phosphorus: 180, sodium: 300 } };
    expect(amountsFromLegacy(real as never, true).potassium_mg).toBe(420);
    expect(bandOfStored({ nutritionData: real as never, summary: { macros: {} } })).toBe("high");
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
