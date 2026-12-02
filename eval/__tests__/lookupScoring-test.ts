import type { NutritionLookup } from "../../src/services/nutritionLookupService";
import type { Recognition } from "../../src/services/recognitionService";
import type { FoodState, ModelEstimate, ModelEstimatePer100g } from "../../src/types/analysis";
import { toLookupRecord } from "../lookup";
import { ManifestItem, ResolvedItem, resolveItem } from "../manifest";
import {
  renderReport,
  scoreEstimate,
  scoreRecord,
  scoreRun,
  summarizeFlow,
  summarizeTypedEstimates,
  typedPairedItemIds,
} from "../scoring";
import type { EvalRecord, EvalRun, Flow, LookupRecord } from "../types";

/** USDA-like dry and cooked values per 100 g: the cooked form carries about a third of the dry one. */
const DRY = { kcal: 347, protein_g: 23.86, potassium_mg: 1246, phosphorus_mg: 367, sodium_mg: 15 };
const COOKED = { kcal: 105, protein_g: 7.02, potassium_mg: 266, phosphorus_mg: 99, sodium_mg: 2 };

function per100g(values: Partial<ModelEstimatePer100g>): ModelEstimatePer100g {
  return {
    kcal: null,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    potassium_mg: null,
    phosphorus_mg: null,
    sodium_mg: null,
    calcium_mg: null,
    magnesium_mg: null,
    ...values,
  };
}

function item(overrides: Partial<ManifestItem> = {}): ResolvedItem {
  return resolveItem({
    id: "mung-dry",
    name: { en: "Split mung beans", gu: "મગની દાળ" },
    synonyms: ["moong dal"],
    lookupState: "dry",
    weightG: 50,
    truth: { per: "100g", potassiumMg: 1246, phosphorusMg: 367, sodiumMg: 15, proteinG: 23.86, kcal: 347 },
    source: "test",
    truthQuality: "database",
    photos: [],
    tags: ["lookup"],
    ...overrides,
  });
}

function lookup(
  estimates: { state: FoodState; values: Partial<ModelEstimatePer100g> }[],
  over: Partial<LookupRecord> = {}
): LookupRecord {
  return {
    dishNameEn: "Mung beans",
    basis: "web",
    sourceCount: 2,
    sourceTitles: ["usda.gov", "Mung beans"],
    preselectedState: null,
    estimates: estimates.map((e) => ({ state: e.state, per100g: per100g(e.values), portionGrams: null })),
    ...over,
  };
}

function record(flow: Flow, over: Partial<EvalRecord> = {}): EvalRecord {
  return {
    itemId: "mung-dry",
    flow,
    photo: null,
    photoSha256: null,
    run: 1,
    requestedWeightG: null,
    durationMs: 1,
    calls: [],
    nutrition: null,
    weightEstimate: null,
    recognition: null,
    error: null,
    skipped: null,
    ...over,
  };
}

/** The old typed path's answer: one estimate, no state. */
function recognition(values: Partial<ModelEstimatePer100g> | null): Recognition {
  const modelEstimate: ModelEstimate | null = values
    ? { dishName: "Mung beans", per100g: per100g(values), ingredients: [], portionGrams: null }
    : null;
  return { candidates: [], modelEstimate, portionGrams: null, ingredients: [], reasoning: "" };
}

function run(items: ResolvedItem[], records: EvalRecord[]): EvalRun {
  return {
    formatVersion: 1,
    runId: "t",
    mode: "live",
    startedAt: "2026-12-02T00:00:00.000Z",
    finishedAt: "2026-12-02T00:00:01.000Z",
    model: "m",
    temperature: 0.4,
    lang: "en",
    options: { limit: null, textOnly: true, runs: 1, concurrency: 1 },
    manifestSha256: "0".repeat(64),
    items,
    records,
  };
}

describe("toLookupRecord", () => {
  const answer: NutritionLookup = {
    dishNameEn: "Mung beans",
    dishNameGu: null,
    estimates: [
      {
        dishName: "Mung beans",
        per100g: per100g(DRY),
        state: "dry",
        basis: "web",
        ingredients: ["mung beans"],
        portionGrams: 50,
      },
      {
        dishName: "Mung beans",
        per100g: per100g(COOKED),
        state: "cooked",
        basis: "web",
        ingredients: ["mung beans"],
        portionGrams: null,
      },
    ],
    preselected: 1,
    basis: "web",
    sources: [
      { title: "usda.gov", uri: "https://vertexaisearch.example/redirect/abc" },
      { title: "https://example.org/mung", uri: "https://vertexaisearch.example/redirect/def" },
    ],
    searchSuggestionHtml: '<div class="chip"><a href="https://www.google.com/search?q=mung">mung</a></div>',
  };

  test("keeps the basis, the source count and titles, each state's values and the preselected state", () => {
    const rec = toLookupRecord(answer);
    expect(rec.basis).toBe("web");
    expect(rec.sourceCount).toBe(2);
    expect(rec.sourceTitles).toEqual(["usda.gov"]);
    expect(rec.preselectedState).toBe("cooked");
    expect(rec.estimates.map((e) => e.state)).toEqual(["dry", "cooked"]);
    expect(rec.estimates[0].per100g.potassium_mg).toBe(1246);
    expect(rec.estimates[0].portionGrams).toBe(50);
    expect(rec.estimates[1].portionGrams).toBeNull();
  });

  test("never carries a source URL or the search-suggestion HTML", () => {
    const json = JSON.stringify(toLookupRecord(answer));
    expect(json).not.toMatch(/https?:/);
    expect(json).not.toMatch(/vertexaisearch|google\.com|<div|href/);
    expect(Object.keys(toLookupRecord(answer)).sort()).toEqual(
      ["basis", "dishNameEn", "estimates", "preselectedState", "sourceCount", "sourceTitles"].sort()
    );
  });

  test("an answer with no estimate and no preselection", () => {
    const rec = toLookupRecord({ ...answer, estimates: [], preselected: null, basis: "memory", sources: [] });
    expect(rec).toMatchObject({ basis: "memory", sourceCount: 0, sourceTitles: [], preselectedState: null });
    expect(rec.estimates).toEqual([]);
  });
});

describe("scoreEstimate", () => {
  test("compares per 100 g with the truth per 100 g and bands the estimate at the item's weight", () => {
    const s = scoreEstimate(per100g(DRY), item());
    expect(s).toMatchObject({ state: "dry", found: true });
    expect(s.values.potassiumMg).toMatchObject({ truth: 1246, model: 1246 });
    expect(s.values.potassiumMg.stat?.pct).toBeCloseTo(0);
    // 50 g of 1246 mg / 100 g is 623 mg: high, as the truth.
    expect(s.bands.potassium).toEqual({ truth: "high", model: "high", agrees: true, under: false });
    expect(s.bands.phosphorus).toEqual({ truth: "medium", model: "medium", agrees: true, under: false });
  });

  test("cooked numbers against a dry truth: a large underestimate and bands that are too low", () => {
    const s = scoreEstimate(per100g(COOKED), item());
    expect(s.values.potassiumMg.stat?.pct).toBeCloseTo(((266 - 1246) / 1246) * 100);
    expect(s.values.kcal.stat?.pct).toBeCloseTo(((105 - 347) / 347) * 100);
    // 50 g of 266 mg / 100 g is 133 mg: low, the truth is high.
    expect(s.bands.potassium).toEqual({ truth: "high", model: "low", agrees: false, under: true });
    expect(s.bands.phosphorus).toMatchObject({ truth: "medium", model: "low", under: true });
    expect(s.bands.sodium).toMatchObject({ truth: "low", model: "low", agrees: true, under: false });
  });

  test("a truth given per portion is converted to per 100 g", () => {
    const portion = item({
      weightG: 150,
      lookupState: "cooked",
      truth: { per: "portion", potassiumMg: 399, phosphorusMg: 148.5, sodiumMg: 3, proteinG: 10.53, kcal: 157.5 },
    });
    const s = scoreEstimate(per100g(COOKED), portion);
    expect(s.state).toBe("cooked");
    expect(s.values.potassiumMg.truth).toBeCloseTo(266);
    expect(s.values.potassiumMg.stat?.pct).toBeCloseTo(0);
    expect(s.values.kcal.truth).toBeCloseTo(105);
    expect(s.bands.potassium).toMatchObject({ truth: "high", model: "high", agrees: true });
  });

  test("a missing value is missing: no error of 0, an unknown band that agrees with nothing", () => {
    const s = scoreEstimate(per100g({ ...DRY, potassium_mg: null }), item());
    expect(s.found).toBe(true);
    expect(s.values.potassiumMg).toEqual({ truth: 1246, model: null, stat: null });
    expect(s.bands.potassium).toEqual({ truth: "high", model: null, agrees: false, under: false });
    expect(s.values.phosphorusMg.stat).not.toBeNull();
  });

  test("no estimate at all: every value missing, no band agrees, even when the truth band is low", () => {
    const s = scoreEstimate(null, item());
    expect(s.found).toBe(false);
    expect(Object.values(s.values).every((v) => v.model === null && v.stat === null)).toBe(true);
    expect(Object.values(s.bands).every((b) => b.model === null && !b.agrees && !b.under)).toBe(true);
  });

  test("% error is skipped for a tiny truth, the absolute error is kept", () => {
    const s = scoreEstimate(per100g({ ...DRY, sodium_mg: 30 }), item());
    expect(s.values.sodiumMg.stat).toMatchObject({ signed: 15, pct: null });
  });

  test("an item without lookupState is scored as eaten", () => {
    expect(scoreEstimate(null, item({ lookupState: undefined })).state).toBe("as_eaten");
  });
});

describe("scoreRecord: lookup_text", () => {
  const dry = item();
  const both = lookup([
    { state: "dry", values: DRY },
    { state: "cooked", values: COOKED },
  ]);

  test("scores the estimate whose state is the item's lookupState", () => {
    const s = scoreRecord(record("lookup_text", { lookup: both }), dry);
    expect(s.status).toBe("ok");
    expect(s.lookup).toMatchObject({ basis: "web", sourceCount: 2, states: ["dry", "cooked"], preselectedState: null });
    expect(s.lookup?.estimate.found).toBe(true);
    expect(s.lookup?.estimate.values.potassiumMg.model).toBe(1246);

    const cooked = item({ id: "mung-cooked", lookupState: "cooked", weightG: 150 });
    const c = scoreRecord(record("lookup_text", { itemId: "mung-cooked", lookup: both }), cooked);
    expect(c.lookup?.estimate.values.potassiumMg.model).toBe(266);
  });

  test("no estimate for the item's state is a miss on an ok record, not a skip and not another state's numbers", () => {
    const onlyCooked = lookup([{ state: "cooked", values: COOKED }]);
    const s = scoreRecord(record("lookup_text", { lookup: onlyCooked }), dry);
    expect(s.status).toBe("ok");
    expect(s.skipped).toBeNull();
    expect(s.lookup?.estimate.found).toBe(false);
    expect(s.lookup?.estimate.values.potassiumMg.model).toBeNull();
    expect(s.lookup?.states).toEqual(["cooked"]);
  });

  test("the model's name is matched against the item's names", () => {
    expect(scoreRecord(record("lookup_text", { lookup: both }), item({ synonyms: ["mung beans"] })).nameMatch).toBe(
      true
    );
    expect(scoreRecord(record("lookup_text", { lookup: { ...both, dishNameEn: "Apple" } }), dry).nameMatch).toBe(false);
  });

  test("errors, skipped records and a record without output", () => {
    const failed = scoreRecord(record("lookup_text", { error: { kind: "timeout", detail: null, status: null } }), dry);
    expect(failed).toMatchObject({ status: "error", errorKind: "timeout", lookup: null });
    expect(scoreRecord(record("lookup_text", { skipped: "why" }), dry)).toMatchObject({ status: "skipped" });
    expect(scoreRecord(record("lookup_text"), dry)).toMatchObject({ status: "error", errorKind: "missing_output" });
  });
});

describe("scoreRecord: the old typed path's estimate", () => {
  test("recognize_text scores its model estimate the same way, whatever state it meant", () => {
    const s = scoreRecord(record("recognize_text", { recognition: recognition(COOKED) }), item());
    expect(s.recognition?.estimate).toMatchObject({ state: "dry", found: true });
    expect(s.recognition?.estimate?.bands.potassium).toMatchObject({ truth: "high", model: "low", under: true });
  });

  test("no model estimate is a miss; the photo flow carries no typed estimate", () => {
    const none = scoreRecord(record("recognize_text", { recognition: recognition(null) }), item());
    expect(none.recognition?.estimate?.found).toBe(false);
    const photo = scoreRecord(record("recognize", { photo: "a.jpg", recognition: recognition(COOKED) }), item());
    expect(photo.recognition?.estimate).toBeNull();
  });
});

describe("summaries and report", () => {
  const dry = item();
  const cooked = item({
    id: "mung-cooked",
    name: { en: "Cooked mung beans", gu: "બાફેલા મગ" },
    lookupState: "cooked",
    weightG: 150,
    truth: { per: "100g", potassiumMg: 266, phosphorusMg: 99, sodiumMg: 2, proteinG: 7.02, kcal: 105 },
  });
  const both = lookup([
    { state: "dry", values: DRY },
    { state: "cooked", values: COOKED },
  ]);
  const records = [
    // Before: the old path answers with cooked-like numbers for both items.
    record("recognize_text", { recognition: recognition(COOKED) }),
    record("recognize_text", { itemId: "mung-cooked", recognition: recognition(COOKED) }),
    // After: run 1 has both states, run 2 of the dry item has only the cooked state (a miss).
    record("lookup_text", { lookup: both }),
    record("lookup_text", { run: 2, lookup: lookup([{ state: "cooked", values: COOKED }], { basis: "memory" }) }),
    record("lookup_text", { itemId: "mung-cooked", lookup: both }),
  ];
  const evalRun = run([dry, cooked], records);
  const scored = scoreRun(evalRun);

  test("summarizeTypedEstimates counts misses and missing values, and bands out of every answer", () => {
    const before = summarizeTypedEstimates(scored, "recognize_text");
    expect(before).toMatchObject({ attempts: 2, noEstimate: 0 });
    expect(before.perKey.potassiumMg.missing).toBe(0);
    // (|266 − 1246| / 1246 + 0) / 2
    expect(before.perKey.potassiumMg.errors.mape).toBeCloseTo((((1246 - 266) / 1246) * 100) / 2);
    expect(before.bands.potassium).toEqual({ agree: 1, under: 1 });

    const after = summarizeTypedEstimates(scored, "lookup_text");
    expect(after).toMatchObject({ attempts: 3, noEstimate: 1 });
    expect(after.perKey.potassiumMg.missing).toBe(1);
    expect(after.perKey.potassiumMg.errors.n).toBe(2);
    expect(after.perKey.potassiumMg.errors.mape).toBeCloseTo(0);
    expect(after.bands.potassium).toEqual({ agree: 2, under: 0 });
    // Sodium truths (15 and 2 mg) are under the % minimum: values present, no % error.
    expect(after.perKey.sodiumMg.errors).toMatchObject({ n: 2, nPct: 0, mape: null });
  });

  test("an item filter limits the summary; pairing keeps the items both paths answered", () => {
    expect(summarizeTypedEstimates(scored, "lookup_text", new Set(["mung-cooked"])).attempts).toBe(1);
    expect([...typedPairedItemIds(scored)].sort()).toEqual(["mung-cooked", "mung-dry"]);
    const lookupFailed = scoreRun(
      run(
        [dry, cooked],
        [
          ...records.slice(0, 2),
          record("lookup_text", { error: { kind: "timeout", detail: null, status: null } }),
          records[4],
        ]
      )
    );
    expect([...typedPairedItemIds(lookupFailed)]).toEqual(["mung-cooked"]);
  });

  test("summarizeFlow counts lookup_text records without verdict or nutrient statistics", () => {
    const s = summarizeFlow(scored, "lookup_text");
    expect(s).toMatchObject({ records: 3, ok: 3, skipped: 0, nutrients: null, verdict: null, recognition: null });
  });

  test("the report puts before and after in one table and names the miss", () => {
    const md = renderReport(evalRun);
    expect(md).toContain("## Typed “Ask AI”: before / after (per 100 g)");
    expect(md).toContain("| lookup_text | 3/3 | 2 | 1 |");
    // dry row: 1 item; answers 1 → 2; no estimate 0 → 1; K MAPE 79% → 0%.
    expect(md).toMatch(/\| dry \| 1 \| 1 → 2 \| 0 → 1 \| 79% → 0% \|/);
    expect(md).toMatch(/\| cooked \| 1 \| 1 → 1 \| 0 → 0 \| 0% → 0% \|/);
    expect(md).toContain("| mung-dry | dry, 50 g | before (recognize_text) | 1246 → 266 (-79%) |");
    expect(md).toContain("| mung-dry | dry, 50 g | after (lookup_text) | 1246 → 1246 (0%) |");
    expect(md).toContain("K high → low · P medium → low · Na low → low");
    expect(md).toContain("2/2 ok; no dry estimate ×1; web, memory; states: dry, cooked");
    expect(md).toContain("Includes 2 lookup reference item(s)");
    // The typed flows stay out of the legacy per-item table and the false-safe headline.
    expect(md).not.toContain("## Per item");
    expect(md).toContain("0 false-safe");
  });

  test("only one path ran: the other side of each cell is a dash", () => {
    const md = renderReport(run([dry], [record("lookup_text", { lookup: both })]));
    expect(md).toContain("Only one of the two paths ran");
    expect(md).toMatch(/\| dry \| 1 \| – → 1 \| – → 0 \| – → 0% \|/);
    expect(md).not.toContain("before (recognize_text)");
  });

  test("a lookup that failed is listed under failed, and the section still renders", () => {
    const md = renderReport(
      run([dry], [record("lookup_text", { error: { kind: "timeout", detail: "40000 ms", status: null } })])
    );
    expect(md).toContain("| lookup_text | 0/1 |");
    expect(md).toContain("| mung-dry | lookup_text | – | 1 | error | timeout: 40000 ms |");
  });

  test("no typed section when neither path produced anything", () => {
    expect(renderReport(run([dry], []))).not.toContain("## Typed");
  });
});
