import {
  amountsOf,
  estimatedKeys,
  fillUnknown,
  isEstimatedSource,
  sourceTagKeyOf,
  sourced,
  sourcesOf,
  unknownKeys,
  type SourcedPer100g,
} from "../nutrientSources";

const base: SourcedPer100g = {
  kcal: sourced(316, "label"),
  protein_g: sourced(15.8, "label"),
  carbs_g: sourced(null, "label"),
  fat_g: sourced(21, "label"),
  potassium_mg: sourced(211, "label"),
  phosphorus_mg: sourced(undefined, "label"),
  sodium_mg: sourced(1210, "label"),
  calcium_mg: sourced(-1, "label"),
  magnesium_mg: sourced(Number.NaN, "label"),
};

describe("nutrientSources", () => {
  test("sourced: anything but a finite amount ≥ 0 is unknown with a null amount, never 0", () => {
    expect(base.carbs_g).toEqual({ amount: null, source: "unknown" });
    expect(base.phosphorus_mg).toEqual({ amount: null, source: "unknown" });
    expect(base.calcium_mg).toEqual({ amount: null, source: "unknown" });
    expect(base.magnesium_mg).toEqual({ amount: null, source: "unknown" });
    expect(sourced(0, "label")).toEqual({ amount: 0, source: "label" });
  });

  test("fillUnknown writes only into unknown slots, and only usable values", () => {
    const filled = fillUnknown(
      base,
      { kcal: 999, phosphorus_mg: 500, calcium_mg: null, magnesium_mg: -3, carbs_g: 10 },
      "off_estimate"
    );
    expect(filled.kcal).toEqual({ amount: 316, source: "label" });
    expect(filled.phosphorus_mg).toEqual({ amount: 500, source: "off_estimate" });
    expect(filled.carbs_g).toEqual({ amount: 10, source: "off_estimate" });
    expect(filled.calcium_mg).toEqual({ amount: null, source: "unknown" });
    expect(filled.magnesium_mg).toEqual({ amount: null, source: "unknown" });
    // A second layer cannot override the first.
    const again = fillUnknown(filled, { phosphorus_mg: 900, calcium_mg: 100 }, "ai_estimate");
    expect(again.phosphorus_mg).toEqual({ amount: 500, source: "off_estimate" });
    expect(again.calcium_mg).toEqual({ amount: 100, source: "ai_estimate" });
    expect(unknownKeys(again)).toEqual(["magnesium_mg"]);
    expect(estimatedKeys(sourcesOf(again))).toEqual(["carbs_g", "phosphorus_mg", "calcium_mg"]);
    expect(amountsOf(again)).toMatchObject({ phosphorus_mg: 500, magnesium_mg: null, kcal: 316 });
  });

  test("source helpers", () => {
    expect(isEstimatedSource("off_estimate")).toBe(true);
    expect(isEstimatedSource("ai_estimate")).toBe(true);
    expect(isEstimatedSource("label")).toBe(false);
    expect(isEstimatedSource(undefined)).toBe(false);
    expect(sourceTagKeyOf("off_estimate")).toBe("kit.source.offEstimate");
    expect(sourceTagKeyOf("ai_estimate")).toBe("kit.source.aiEstimate");
    // A guess from the name and category alone is an estimate with its own, weaker wording (D-062).
    expect(isEstimatedSource("ai_guess")).toBe(true);
    expect(sourceTagKeyOf("ai_guess")).toBe("kit.source.aiGuess");
    // Worked out from the label's % Daily Value (USDA): rounded, so an estimate with its own tag.
    expect(isEstimatedSource("label_dv")).toBe(true);
    expect(sourceTagKeyOf("label_dv")).toBe("kit.source.labelDv");
    expect(sourceTagKeyOf("label")).toBeNull();
    expect(sourceTagKeyOf("unknown")).toBeNull();
    expect(estimatedKeys(undefined)).toEqual([]);
  });
});
