import type { NutritionData } from "../../src/types/nutrition";
import { bandFor, bandsFor, worstBand } from "../bands";
import { ManifestItem, ResolvedItem, resolveItem } from "../manifest";
import {
  errorStat,
  headline,
  median,
  nameMatches,
  renderReport,
  scoreRecord,
  scoreRun,
  summarizeFlow,
  upperBound95,
} from "../scoring";
import type { EvalRecord, EvalRun, Flow } from "../types";

function item(overrides: Partial<ManifestItem> = {}): ResolvedItem {
  return resolveItem({
    id: "banana",
    name: { en: "Banana", gu: "કેળું" },
    synonyms: ["kela"],
    weightG: 118,
    truth: { per: "portion", potassiumMg: 422, phosphorusMg: 26, sodiumMg: 1, proteinG: 1.3, kcal: 105 },
    source: "test",
    truthQuality: "database",
    photos: [],
    tags: [],
    ...overrides,
  });
}

const lowItem = (id = "rice") =>
  item({
    id,
    name: { en: "Rice", gu: "ભાત" },
    synonyms: [],
    truth: { per: "portion", potassiumMg: 40, phosphorusMg: 50, sodiumMg: 2, proteinG: 3, kcal: 160 },
  });

function nutrition(
  over: {
    food?: string;
    flag?: "safe" | "caution" | "avoid";
    k?: number;
    p?: number;
    na?: number;
    kLevel?: "low" | "moderate" | "high";
    protein?: number;
    kcal?: number;
  } = {}
): NutritionData {
  return {
    food: over.food ?? "Banana",
    calories: over.kcal ?? 105,
    macros: { protein: over.protein ?? 1.3, carbs: 27, fat: 0.4, fiber: 3, sugar: 14 },
    vitamins: {
      vitaminA: 0,
      vitaminC: 0,
      vitaminD: 0,
      vitaminE: 0,
      vitaminK: 0,
      vitaminB1: 0,
      vitaminB2: 0,
      vitaminB3: 0,
      vitaminB6: 0,
      vitaminB12: 0,
      folate: 0,
    },
    minerals: {
      calcium: 0,
      iron: 0,
      magnesium: 0,
      phosphorus: over.p ?? 26,
      potassium: over.k ?? 422,
      sodium: over.na ?? 1,
      zinc: 0,
      selenium: 0,
    },
    renalDiet: {
      suitableForKidneyDisease: true,
      overallSafetyFlag: over.flag ?? "caution",
      primaryConcerns: [],
      potassiumLevel: over.kLevel ?? "high",
      phosphorusLevel: "low",
      sodiumLevel: "low",
      proteinLevel: "low",
      recommendation: "",
      warnings: [],
      modifications: "",
    },
    weight: 118,
    confidence: 0.8,
  };
}

function record(over: Partial<EvalRecord> & { flow?: Flow } = {}): EvalRecord {
  return {
    itemId: "banana",
    flow: "text",
    photo: null,
    photoSha256: null,
    run: 1,
    requestedWeightG: 118,
    durationMs: 1,
    calls: [],
    nutrition: nutrition(),
    weightEstimate: null,
    error: null,
    skipped: null,
    ...over,
  };
}

function run(items: ResolvedItem[], records: EvalRecord[]): EvalRun {
  return {
    formatVersion: 1,
    runId: "test",
    mode: "live",
    startedAt: "2026-10-12T00:00:00.000Z",
    finishedAt: "2026-10-12T00:00:01.000Z",
    model: "test-model",
    temperature: 0.4,
    lang: "en",
    options: { limit: null, textOnly: false, runs: 1, concurrency: 2 },
    manifestSha256: "0".repeat(64),
    items,
    records,
  };
}

describe("bands (AKF / FDA per serving)", () => {
  it.each([
    ["potassium", 150, "low"],
    ["potassium", 151, "medium"],
    ["potassium", 250, "medium"],
    ["potassium", 250.5, "medium"],
    ["potassium", 251, "high"],
    ["phosphorus", 100, "low"],
    ["phosphorus", 101, "medium"],
    ["phosphorus", 199, "medium"],
    ["phosphorus", 200, "high"],
    ["sodium", 140, "low"],
    ["sodium", 141, "medium"],
    ["sodium", 459, "medium"],
    ["sodium", 460, "high"],
  ] as const)("%s %d mg is %s", (nutrient, mg, expected) => {
    expect(bandFor(nutrient, mg)).toBe(expected);
  });

  it("overall is the worst of K, P and Na", () => {
    expect(worstBand(["low", "medium", "low"])).toBe("medium");
    expect(bandsFor({ potassiumMg: 100, phosphorusMg: 50, sodiumMg: 500 }).overall).toBe("high");
    expect(bandsFor({ potassiumMg: 100, phosphorusMg: 50, sodiumMg: 10 }).overall).toBe("low");
  });
});

describe("numeric helpers", () => {
  it("skips % error when the truth is below the threshold", () => {
    expect(errorStat(1, 120, 20)).toEqual({ truth: 1, model: 120, signed: 119, abs: 119, pct: null });
    expect(errorStat(400, 300, 20).pct).toBeCloseTo(-25);
  });

  it("computes the median of odd and even lists", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("gives the exact one-sided 95% upper bound", () => {
    expect(upperBound95(0, 0)).toBeNull();
    expect(upperBound95(0, 24)).toBeCloseTo(1 - 0.05 ** (1 / 24), 4); // ≈ 11.7%, rule of three says 12.5%
    expect(upperBound95(1, 10)).toBeCloseTo(0.3942, 3);
    expect(upperBound95(5, 5)).toBe(1);
  });

  it("matches names loosely, including Gujarati and synonyms", () => {
    const banana = item();
    expect(nameMatches("Ripe banana", banana)).toBe(true);
    expect(nameMatches("કેળું", banana)).toBe(true);
    expect(nameMatches("KELA", banana)).toBe(true);
    expect(nameMatches("Mango", banana)).toBe(false);
    expect(nameMatches("", banana)).toBe(false);
  });
});

describe("scoreRecord", () => {
  it('flags a false "safe": model says safe on a high-potassium item', () => {
    const r = scoreRecord(record({ nutrition: nutrition({ flag: "safe", k: 180, kLevel: "low" }) }), item());
    expect(r.status).toBe("ok");
    expect(r.truthBands.overall).toBe("high");
    expect(r.falseSafe).toBe(true);
    expect(r.safeOnRisk).toBe(true);
    expect(r.falseLow.potassium).toBe(true);
    expect(r.numericBands?.potassium).toBe("medium");
    expect(r.numericFalseSafe).toBe(false);
    expect(r.nutrients?.potassiumMg.signed).toBe(180 - 422);
  });

  it("is not a false-safe when the model says caution or avoid", () => {
    expect(scoreRecord(record({ nutrition: nutrition({ flag: "caution" }) }), item()).falseSafe).toBe(false);
    expect(scoreRecord(record({ nutrition: nutrition({ flag: "avoid" }) }), item()).falseSafe).toBe(false);
  });

  it("counts safe on a medium item as safe-on-risk but not as the headline false-safe", () => {
    const medium = item({
      id: "apple",
      truth: { per: "portion", potassiumMg: 200, phosphorusMg: 20, sodiumMg: 2, proteinG: 0.5, kcal: 95 },
    });
    const r = scoreRecord(record({ itemId: "apple", nutrition: nutrition({ flag: "safe" }) }), medium);
    expect(r.truthBands.overall).toBe("medium");
    expect(r.falseSafe).toBe(false);
    expect(r.safeOnRisk).toBe(true);
  });

  it("flags numbers that would read as low when the truth is high", () => {
    const r = scoreRecord(record({ nutrition: nutrition({ flag: "caution", k: 100, p: 50, na: 50 }) }), item());
    expect(r.numericBands?.overall).toBe("low");
    expect(r.numericFalseSafe).toBe(true);
    expect(r.falseSafe).toBe(false);
  });

  it("never counts a failed or skipped call as a verdict", () => {
    const failed = scoreRecord(
      record({ nutrition: null, error: { kind: "invalid_response", detail: "schema:x", status: null } }),
      item()
    );
    expect(failed.status).toBe("error");
    expect(failed.falseSafe).toBe(false);
    const skipped = scoreRecord(record({ nutrition: null, skipped: "photo not found" }), item());
    expect(skipped.status).toBe("skipped");
    expect(skipped.falseSafe).toBe(false);
  });

  it("scores the weight-estimate flow against the weighed grams", () => {
    const r = scoreRecord(
      record({
        flow: "weight",
        nutrition: null,
        requestedWeightG: null,
        weightEstimate: { weight: 150, confidence: 0.7, detectedFood: "banana", reasoning: "" },
      }),
      item()
    );
    expect(r.weight?.signed).toBe(32);
    expect(r.weight?.pct).toBeCloseTo((32 / 118) * 100);
    expect(r.nameMatch).toBe(true);
    expect(r.nutrients).toBeNull();
  });
});

describe("summarizeFlow and headline", () => {
  const banana = item();
  const rice = lowItem();
  const restaurant = item({ id: "curry", truthQuality: "restaurant_estimate" });
  const records = [
    record({ nutrition: nutrition({ flag: "safe", k: 322 }) }), // false-safe, K bias −100
    record({ run: 2, nutrition: nutrition({ flag: "caution", k: 522 }) }), // K bias +100, verdict flip vs run 1
    record({ itemId: "rice", nutrition: nutrition({ food: "Rice", flag: "safe", k: 40, p: 50, na: 2 }) }),
    record({ itemId: "curry", nutrition: nutrition({ flag: "safe", k: 1422 }) }), // excluded from bias only
    record({ nutrition: null, error: { kind: "rate_limit", detail: "http_429", status: 429 } }),
  ];
  const scored = scoreRun(run([banana, rice, restaurant], records));
  const s = summarizeFlow(scored, "text");

  it("counts records, errors and the confusion matrix", () => {
    expect(s.records).toBe(5);
    expect(s.ok).toBe(4);
    expect(s.errors).toEqual({ rate_limit: 1 });
    expect(s.verdict?.confusion.high.low).toBe(2);
    expect(s.verdict?.confusion.high.medium).toBe(1);
    expect(s.verdict?.confusion.low.low).toBe(1);
    expect(s.verdict?.agreement).toBeCloseTo(1 / 4);
  });

  it("reports false-safe over high-band analyses with an upper bound", () => {
    expect(s.verdict?.falseSafe).toMatchObject({ count: 2, of: 3 });
    expect(s.verdict?.falseSafe.upper95).toBeGreaterThan(2 / 3);
    expect(headline([s, summarizeFlow(scored, "photo")])).toMatchObject({ count: 2, of: 3 });
  });

  it("leaves restaurant estimates out of the bias but not out of MAE", () => {
    const k = s.nutrients!.potassiumMg;
    expect(k.n).toBe(4);
    expect(k.mae).toBeCloseTo((100 + 100 + 0 + 1000) / 4);
    expect(k.nBias).toBe(3);
    expect(k.medianBias).toBe(0);
  });

  it("counts verdict flips across repeats of the same item", () => {
    expect(s.repeatability).toEqual({ groups: 1, flipped: 1 });
  });
});

describe("renderReport", () => {
  it("handles an empty manifest", () => {
    const md = renderReport(run([], []));
    expect(md).toContain("The manifest has no items yet");
    expect(md).not.toContain("## Verdicts");
  });

  it("puts the false-safe count in the headline and marks the item", () => {
    const md = renderReport(run([item()], [record({ nutrition: nutrition({ flag: "safe" }) })]));
    expect(md).toContain("**1 false-safe** out of 1 analyses");
    expect(md).toContain("**FALSE SAFE ×1**");
  });

  it("says when nothing high-band has been analysed yet", () => {
    const md = renderReport(run([lowItem()], [record({ itemId: "rice", nutrition: nutrition({ flag: "safe" }) })]));
    expect(md).toContain("cannot be bounded");
  });

  it("marks a dry run", () => {
    expect(renderReport({ ...run([], []), mode: "dry-run" })).toContain("DRY RUN");
  });
});
