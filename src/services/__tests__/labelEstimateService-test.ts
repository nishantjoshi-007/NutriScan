import labelEstimateFixture from "../ai/__tests__/fixtures/label-estimate-cheese.json";
import { AiError } from "../ai/errors";
import { parseJsonResponse, retryPolicy } from "../ai/geminiClient";
import { LabelEstimateResponseSchema, labelEstimateResponseSchema } from "../ai/schemas";
import labelEstimateService, {
  buildLabelEstimatePrompt,
  needsAiEstimate,
  type LabelEstimateInput,
} from "../labelEstimateService";
import type { SourcedPer100g } from "../../utils/nutrientSources";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Processed cheese: the label has everything but phosphorus and magnesium; OFF had no estimate. */
const cheese: SourcedPer100g = {
  kcal: { amount: 316, source: "label" },
  protein_g: { amount: 15.8, source: "label" },
  carbs_g: { amount: 10.5, source: "label" },
  fat_g: { amount: 21, source: "label" },
  potassium_mg: { amount: 211, source: "label" },
  phosphorus_mg: { amount: null, source: "unknown" },
  sodium_mg: { amount: 1210, source: "label" },
  calcium_mg: { amount: 1368, source: "label" },
  magnesium_mg: { amount: null, source: "unknown" },
};

function input(over: Partial<LabelEstimateInput> = {}): LabelEstimateInput {
  return {
    productName: "American slices",
    brand: "Kraft Singles",
    ingredientsText: "Milk, whey, salt, sodium phosphate, lactic acid",
    per100g: clone(cheese),
    ...over,
  };
}

function okResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  } as unknown as Response;
}

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

function sentBody(call = 0) {
  return JSON.parse(fetchMock.mock.calls[call][1].body as string) as {
    contents: { parts: { text?: string }[] }[];
    generationConfig: {
      thinkingConfig?: { thinkingLevel?: string };
      temperature?: number;
      responseFormat?: {
        text?: { schema?: { properties?: Record<string, { properties?: Record<string, unknown> }> } };
      };
    };
  };
}

beforeAll(() => {
  retryPolicy.baseDelayMs = 0;
});
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

function invalidKind(payload: unknown, schema = LabelEstimateResponseSchema): string {
  try {
    parseJsonResponse(JSON.stringify(payload), schema);
  } catch (e) {
    expect(e).toBeInstanceOf(AiError);
    return (e as AiError).kind;
  }
  throw new Error("expected a parse failure");
}

describe("labelEstimateResponseSchema", () => {
  const pk = labelEstimateResponseSchema(["phosphorus_mg", "magnesium_mg"]);

  test("the fixture parses; null stays null (never 0)", () => {
    const r = parseJsonResponse(JSON.stringify(labelEstimateFixture), pk);
    expect(r.estimatedPer100g).toEqual({ phosphorus_mg: 820, magnesium_mg: null });
  });

  test("all nulls are a valid answer (the ingredients support no estimate)", () => {
    const r = parseJsonResponse(JSON.stringify({ estimatedPer100g: { phosphorus_mg: null, magnesium_mg: null } }), pk);
    expect(r.estimatedPer100g).toEqual({ phosphorus_mg: null, magnesium_mg: null });
  });

  test("wrong types, missing keys and impossible values are invalid_response, not a default", () => {
    expect(invalidKind({ estimatedPer100g: { phosphorus_mg: "820", magnesium_mg: null } }, pk)).toBe(
      "invalid_response"
    );
    expect(invalidKind({ estimatedPer100g: { phosphorus_mg: 820 } }, pk)).toBe("invalid_response");
    expect(invalidKind({ estimatedPer100g: { phosphorus_mg: -5, magnesium_mg: null } }, pk)).toBe("invalid_response");
    expect(invalidKind({ estimatedPer100g: { phosphorus_mg: 200_000, magnesium_mg: null } }, pk)).toBe(
      "invalid_response"
    );
    expect(invalidKind({ phosphorus_mg: 820, magnesium_mg: null }, pk)).toBe("invalid_response");
  });

  test("a key that was not asked for is stripped, so a label value can never come back", () => {
    const r = parseJsonResponse(
      JSON.stringify({ estimatedPer100g: { phosphorus_mg: 820, magnesium_mg: 20, sodium_mg: 5 } }),
      pk
    );
    expect(r.estimatedPer100g).toEqual({ phosphorus_mg: 820, magnesium_mg: 20 });
  });
});

describe("needsAiEstimate", () => {
  test("only when K, P, Na, protein or energy is unknown and there is an ingredient list", () => {
    expect(needsAiEstimate(input())).toBe(true);
    expect(needsAiEstimate(input({ ingredientsText: null }))).toBe(false);
    expect(needsAiEstimate(input({ ingredientsText: "   " }))).toBe(false);
    // Only calcium / magnesium / macros missing: not worth a call.
    const onlyMinor = clone(cheese);
    onlyMinor.phosphorus_mg = { amount: 700, source: "off_estimate" };
    expect(needsAiEstimate(input({ per100g: onlyMinor }))).toBe(false);
    const noKcal = clone(onlyMinor);
    noKcal.kcal = { amount: null, source: "unknown" };
    expect(needsAiEstimate(input({ per100g: noKcal }))).toBe(true);
  });
});

describe("buildLabelEstimatePrompt", () => {
  test("anchors the known values, asks only for the missing ones, quotes the product as data, no verdicts", () => {
    const withOff = clone(cheese);
    withOff.magnesium_mg = { amount: 24.6, source: "off_estimate" };
    const prompt = buildLabelEstimatePrompt(input({ per100g: withOff }), ["phosphorus_mg"]);
    expect(prompt).toContain("- potassium: 211 mg (printed on the label)");
    expect(prompt).toContain("- protein: 15.8 g (printed on the label)");
    expect(prompt).toContain("- magnesium: 24.6 mg (estimated by Open Food Facts from the ingredients)");
    expect(prompt).toContain("Estimate only these values, per 100 g of the product as sold: phosphorus (mg).");
    expect(prompt).toContain("do not change or repeat them");
    expect(prompt).toContain("Use null for any value the ingredient list does not support");
    expect(prompt).toContain(
      JSON.stringify({
        name: "American slices",
        brand: "Kraft Singles",
        ingredients: "Milk, whey, salt, sodium phosphate, lactic acid",
      })
    );
    expect(prompt).toMatch(/give no levels, ratings or advice/);
    expect(prompt).not.toMatch(/\bsafe\b|kidney|CKD|limit/i);
  });

  test("long ingredient text is cut before it goes into the prompt", () => {
    const prompt = buildLabelEstimatePrompt(input({ ingredientsText: "x".repeat(5000) }), ["phosphorus_mg"]);
    expect(prompt).toContain("x".repeat(1500));
    expect(prompt).not.toContain("x".repeat(1501));
  });
});

describe("labelEstimateService.fillGaps", () => {
  test("one call for the missing keys only; estimates land as ai_estimate; anchors untouched", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ estimatedPer100g: { phosphorus_mg: 820, magnesium_mg: null } }));
    const result = await labelEstimateService.fillGaps(input());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = sentBody();
    const asked = body.generationConfig.responseFormat?.text?.schema?.properties?.estimatedPer100g?.properties ?? {};
    expect(Object.keys(asked).sort()).toEqual(["magnesium_mg", "phosphorus_mg"]);
    expect(body.generationConfig.thinkingConfig?.thinkingLevel).toBe("minimal");
    expect(body.generationConfig).not.toHaveProperty("temperature");

    expect(result.status).toBe("estimated");
    expect(result.requestedKeys).toEqual(["phosphorus_mg", "magnesium_mg"]);
    expect(result.per100g).toEqual({
      ...cheese,
      phosphorus_mg: { amount: 820, source: "ai_estimate" },
      // null from the model stays unknown, never 0.
      magnesium_mg: { amount: null, source: "unknown" },
    });
  });

  test("an answer that sneaks in a label key cannot change the label value", async () => {
    fetchMock.mockResolvedValueOnce(
      okResponse({ estimatedPer100g: { phosphorus_mg: 820, magnesium_mg: 20, potassium_mg: 999, sodium_mg: 1 } })
    );
    const result = await labelEstimateService.fillGaps(input());
    expect(result.per100g.potassium_mg).toEqual({ amount: 211, source: "label" });
    expect(result.per100g.sodium_mg).toEqual({ amount: 1210, source: "label" });
    expect(result.per100g.magnesium_mg).toEqual({ amount: 20, source: "ai_estimate" });
  });

  test("an OFF estimate already in place is an anchor, not a gap", async () => {
    const withOff = clone(cheese);
    withOff.magnesium_mg = { amount: 24.6, source: "off_estimate" };
    fetchMock.mockResolvedValueOnce(okResponse({ estimatedPer100g: { phosphorus_mg: 820 } }));
    const result = await labelEstimateService.fillGaps(input({ per100g: withOff }));
    expect(result.requestedKeys).toEqual(["phosphorus_mg"]);
    expect(result.per100g.magnesium_mg).toEqual({ amount: 24.6, source: "off_estimate" });
    expect(result.per100g.phosphorus_mg).toEqual({ amount: 820, source: "ai_estimate" });
  });

  test("nothing worth a call: no request, values unchanged", async () => {
    const result = await labelEstimateService.fillGaps(input({ ingredientsText: null }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ per100g: cheese, status: "skipped", requestedKeys: [] });
  });

  test("a wrong-typed answer (invalid_response) leaves the gaps unknown and never throws", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ estimatedPer100g: { phosphorus_mg: "lots", magnesium_mg: null } }));
    const result = await labelEstimateService.fillGaps(input());
    expect(result.status).toBe("failed");
    expect(result.per100g).toEqual(cheese);
  });

  test("offline / network failure leaves the gaps unknown and never throws", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network request failed"));
    const result = await labelEstimateService.fillGaps(input());
    expect(result.status).toBe("failed");
    expect(result.per100g.phosphorus_mg).toEqual({ amount: null, source: "unknown" });
  });

  test("a server error leaves the gaps unknown after one attempt (no retries, 20 s timeout)", async () => {
    const timeout = jest.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) } as unknown as Response);
    const result = await labelEstimateService.fillGaps(input());
    expect(result.status).toBe("failed");
    expect(result.per100g).toEqual(cheese);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(20_000);
  });

  test("an estimate over the physical cap per 100 g is unknown, never shown", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ estimatedPer100g: { phosphorus_mg: 6000, magnesium_mg: 20 } }));
    const result = await labelEstimateService.fillGaps(input());
    expect(result.status).toBe("estimated");
    expect(result.per100g.phosphorus_mg).toEqual({ amount: null, source: "unknown" });
    expect(result.per100g.magnesium_mg).toEqual({ amount: 20, source: "ai_estimate" });
  });

  test("an estimated macro that takes protein + carbs + fat over 105 g is dropped; label macros stay", async () => {
    const noFat = clone(cheese);
    noFat.fat_g = { amount: null, source: "unknown" };
    fetchMock.mockResolvedValueOnce(
      okResponse({ estimatedPer100g: { fat_g: 90, phosphorus_mg: 820, magnesium_mg: null } })
    );
    const result = await labelEstimateService.fillGaps(input({ per100g: noFat }));
    expect(result.requestedKeys).toContain("fat_g");
    // 15.8 + 10.5 (label) + 90 (AI) = 116.3 g > 105 g.
    expect(result.per100g.fat_g).toEqual({ amount: null, source: "unknown" });
    expect(result.per100g.protein_g).toEqual({ amount: 15.8, source: "label" });
    expect(result.per100g.carbs_g).toEqual({ amount: 10.5, source: "label" });
    expect(result.per100g.phosphorus_mg).toEqual({ amount: 820, source: "ai_estimate" });
  });
});
