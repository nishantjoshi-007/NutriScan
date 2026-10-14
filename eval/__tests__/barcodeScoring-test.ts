import { ManifestItem, resolveItem, ResolvedItem } from "../manifest";
import { renderReport, scoreRecord, scoreRun, summarizeBarcode } from "../scoring";
import type { EvalRecord, EvalRun } from "../types";

const cheese: ResolvedItem = resolveItem({
  id: "cheese",
  name: { en: "Cheese slices", gu: "ચીઝ" },
  synonyms: [],
  weightG: 21,
  truth: { per: "100g", potassiumMg: 200, phosphorusMg: 700, sodiumMg: 1400, proteinG: 18, kcal: 320 },
  source: "synthetic",
  truthQuality: "label",
  packaged: {
    barcode: "2001234005678",
    productName: "Cheese slices",
    ingredientsText: "Cheese, sodium phosphate",
    labelPer100g: {
      kcal: 320,
      protein_g: 18,
      carbs_g: 6,
      fat_g: 24,
      potassium_mg: 200,
      phosphorus_mg: 700,
      sodium_mg: 1400,
      calcium_mg: 600,
      magnesium_mg: 25,
    },
    hideKeys: ["potassium_mg", "phosphorus_mg", "magnesium_mg"],
  },
  photos: [],
  tags: [],
} satisfies ManifestItem);

function record(overrides: Partial<EvalRecord> = {}): EvalRecord {
  return {
    itemId: "cheese",
    flow: "barcode_estimate",
    photo: null,
    photoSha256: null,
    run: 1,
    requestedWeightG: null,
    durationMs: 1,
    calls: [],
    nutrition: null,
    weightEstimate: null,
    recognition: null,
    labelEstimate: {
      requestedKeys: ["potassium_mg", "phosphorus_mg", "magnesium_mg"],
      status: "estimated",
      estimated: { potassium_mg: 100, phosphorus_mg: 770, magnesium_mg: null },
    },
    error: null,
    skipped: null,
    ...overrides,
  };
}

function run(records: EvalRecord[]): EvalRun {
  return {
    formatVersion: 1,
    runId: "t",
    mode: "live",
    startedAt: "2026-10-13T00:00:00.000Z",
    finishedAt: "2026-10-13T00:00:01.000Z",
    model: "m",
    temperature: 0.4,
    lang: "en",
    options: { limit: null, textOnly: false, runs: 1, concurrency: 1 },
    manifestSha256: "0".repeat(64),
    items: [cheese],
    records,
  };
}

describe("barcode_estimate scoring", () => {
  it("scores each requested key against the label and keeps null as no estimate", () => {
    const s = scoreRecord(record(), cheese);
    expect(s.status).toBe("ok");
    expect(s.barcode?.requestedKeys).toEqual(["potassium_mg", "phosphorus_mg", "magnesium_mg"]);
    expect(s.barcode?.perKey.potassium_mg?.stat?.signed).toBe(-100);
    expect(s.barcode?.perKey.potassium_mg?.stat?.pct).toBeCloseTo(-50);
    expect(s.barcode?.perKey.phosphorus_mg?.stat?.pct).toBeCloseTo(10);
    expect(s.barcode?.perKey.magnesium_mg?.stat).toBeNull();
    expect(s.nutrients).toBeNull();
    expect(s.falseSafe).toBe(false);
  });

  it("summarizes per key: n, no-estimate count, MAE, MAPE and within bands", () => {
    const scored = scoreRun(
      run([
        record(),
        record({
          run: 2,
          labelEstimate: {
            requestedKeys: ["potassium_mg", "phosphorus_mg", "magnesium_mg"],
            status: "estimated",
            estimated: { potassium_mg: 260, phosphorus_mg: 630, magnesium_mg: 30 },
          },
        }),
      ])
    );
    const by = Object.fromEntries(summarizeBarcode(scored).map((k) => [k.key, k]));
    expect(Object.keys(by)).toEqual(["potassium_mg", "phosphorus_mg", "magnesium_mg"]);
    expect(by.potassium_mg.asked).toBe(2);
    expect(by.potassium_mg.errors.mae).toBe(80); // |−100|, |+60|
    expect(by.potassium_mg.errors.mape).toBeCloseTo(40); // 50 %, 30 %
    expect(by.potassium_mg.errors.within30).toBeCloseTo(0.5);
    expect(by.potassium_mg.errors.medianBias).toBe(-20);
    expect(by.phosphorus_mg.errors.within20).toBe(1);
    expect(by.magnesium_mg.asked).toBe(2);
    expect(by.magnesium_mg.noEstimate).toBe(1);
    expect(by.magnesium_mg.errors.n).toBe(1);
    expect(by.magnesium_mg.errors.mae).toBe(5);
  });

  it("counts an error record (estimate_failed) as an error and renders the report sections", () => {
    const failed = record({
      run: 2,
      labelEstimate: null,
      error: { kind: "estimate_failed", detail: "requested: potassium_mg", status: null },
    });
    const r = run([record(), failed]);
    const md = renderReport(r);
    expect(md).toContain("## Barcode gap estimate (AI layer)");
    expect(md).toMatch(/\| Potassium \(mg\) \| 1 \| 0 \|/);
    expect(md).toMatch(/\| Magnesium \(mg\) \| 1 \| 1 \|/);
    expect(md).toContain("Potassium 200 → 100 (-50%)");
    expect(md).toContain("Magnesium 25 → no estimate");
    expect(md).toContain("1/2 ok (estimated)");
    expect(md).toContain("estimate_failed: requested: potassium_mg");
    expect(md).not.toContain("## Per item");
    expect(md).toContain("No successful analysis of an item whose truth band is high yet");
  });

  it("flags a record without output as an error", () => {
    expect(scoreRecord(record({ labelEstimate: null }), cheese).errorKind).toBe("missing_output");
  });
});
