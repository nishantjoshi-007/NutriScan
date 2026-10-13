import type { Recognition } from "../../src/services/recognitionService";
import type { DishCandidate } from "../../src/types/analysis";
import { ManifestItem, parseManifest, ResolvedItem, resolveItem } from "../manifest";
import { candidateMatches, renderReport, scoreRecord, scoreRun, summarizeFlow } from "../scoring";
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

const table = (foodId: string, nameEn: string): DishCandidate => ({
  foodId,
  nameEn,
  nameGu: null,
  quality: "reference",
  matchedBy: "exact:x",
});
const model = (nameEn: string): DishCandidate => ({
  foodId: null,
  nameEn,
  nameGu: null,
  quality: "model",
  matchedBy: "model",
});

function recognition(candidates: DishCandidate[], portionGrams: number | null = 120): Recognition {
  return { candidates, modelEstimate: null, portionGrams, ingredients: [], reasoning: "" };
}

function record(flow: Flow, rec: Recognition | null, over: Partial<EvalRecord> = {}): EvalRecord {
  return {
    itemId: "banana",
    flow,
    photo: flow === "recognize" ? "b.jpg" : null,
    photoSha256: null,
    run: 1,
    requestedWeightG: null,
    durationMs: 1,
    calls: [],
    nutrition: null,
    weightEstimate: null,
    recognition: rec,
    error: null,
    skipped: null,
    ...over,
  };
}

describe("candidateMatches", () => {
  test("by expected food id when the item lists them, ignoring look-alike names", () => {
    const banana = item({ foodIds: ["fndds:2709224"] });
    expect(candidateMatches(table("fndds:2709224", "Banana, raw"), banana)).toBe(true);
    expect(candidateMatches(table("fndds:2709200", "Banana chips"), banana)).toBe(false);
  });

  test("by loose name otherwise", () => {
    expect(candidateMatches(table("fndds:1", "Banana, raw"), item())).toBe(true);
    expect(candidateMatches(table("fndds:2", "Apple"), item())).toBe(false);
  });
});

describe("scoreRecord: recognize flows", () => {
  const banana = item({ foodIds: ["fndds:2709224"] });

  test("rank, top-1, top-5 over table candidates only; portion error on the photo flow", () => {
    const s = scoreRecord(
      record(
        "recognize",
        recognition(
          [table("fndds:2709200", "Banana chips"), table("fndds:2709224", "Banana, raw"), model("Banana")],
          130
        )
      ),
      banana
    );
    expect(s.recognition).toMatchObject({ rank: 2, top1: false, top5: true, byId: true, tableCandidates: 2 });
    expect(s.recognition?.modelNameMatch).toBe(true);
    expect(s.recognition?.portion?.signed).toBe(12);
    expect(s.nutrients).toBeNull();
    expect(s.falseSafe).toBe(false);
  });

  test("a model-only answer is not a hit, and the text flow has no portion error", () => {
    const s = scoreRecord(record("recognize_text", recognition([model("Banana")], 118)), banana);
    expect(s.recognition).toMatchObject({ rank: null, top1: false, top5: false, tableCandidates: 0, portion: null });
  });

  test("a hit at rank 6 is outside the top 5", () => {
    const cands = [
      ...Array.from({ length: 5 }, (_, i) => table(`fndds:${i}`, `Other ${i}`)),
      table("fndds:2709224", "x"),
    ];
    expect(scoreRecord(record("recognize", recognition(cands)), banana).recognition).toMatchObject({
      rank: 6,
      top5: false,
    });
  });

  test("missing output is an error, not a miss", () => {
    expect(scoreRecord(record("recognize", null), banana).status).toBe("error");
  });
});

describe("summarizeFlow and the report", () => {
  test("counts top-1 / top-5, portion stats and top-1 changes between runs", () => {
    const banana = item({ foodIds: ["fndds:2709224"] });
    const records = [
      record("recognize", recognition([table("fndds:2709224", "Banana, raw"), model("Banana")], 118)),
      record("recognize", recognition([table("fndds:9", "Plantain"), table("fndds:2709224", "Banana, raw")], 177), {
        run: 2,
      }),
      record("recognize", null, { run: 3, error: { kind: "timeout", detail: "timeout", status: null } }),
    ];
    const scored = scoreRun({ items: [banana], records });
    const s = summarizeFlow(scored, "recognize");
    expect(s.recognition).toMatchObject({ n: 2, top1: 1, top5: 2, byId: 2, noTableCandidate: 0 });
    expect(s.recognition?.portion.mae).toBeCloseTo(29.5);
    expect(s.repeatability).toEqual({ groups: 1, flipped: 1 });
    expect(s.verdict).toBeNull();

    const report = renderReport({
      formatVersion: 1,
      runId: "t",
      mode: "live",
      startedAt: "",
      finishedAt: "",
      model: "m",
      temperature: 0.4,
      thinkingLevel: "minimal",
      lang: "en",
      options: { limit: null, textOnly: false, runs: 3, concurrency: 2 },
      manifestSha256: "0".repeat(64),
      items: [banana],
      records,
    } satisfies EvalRun);
    expect(report).toContain("## Recognition (v2: food-table candidates)");
    expect(report).toMatch(/\| recognize \| 2\/3 \| 1\/2 \(50%\) \| 2\/2 \(100%\) \| food id \|/);
    expect(report).toContain("thinking minimal (recognize)");
    // Recognition records never enter the false-safe headline or the nutrient tables.
    expect(report).not.toContain("| recognize | 2/3 | –");
  });
});

describe("manifest foodIds", () => {
  test("optional, and must look like food-table ids", () => {
    const base = {
      id: "x",
      name: { en: "X", gu: "X" },
      weightG: 1,
      truth: { per: "portion", potassiumMg: 1, phosphorusMg: 1, sodiumMg: 1, proteinG: 1, kcal: 1 },
      source: "s",
      truthQuality: "database",
    };
    expect(parseManifest({ version: 1, items: [base] })[0].foodIds).toBeUndefined();
    expect(parseManifest({ version: 1, items: [{ ...base, foodIds: ["indb:ASC096"] }] })[0].foodIds).toEqual([
      "indb:ASC096",
    ]);
    expect(() => parseManifest({ version: 1, items: [{ ...base, foodIds: ["banana"] }] })).toThrow(/food-table id/);
  });
});
