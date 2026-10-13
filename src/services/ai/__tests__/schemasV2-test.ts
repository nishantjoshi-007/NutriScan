import recognitionFixture from "./fixtures/recognition-toor-dal.json";
import explanationFixture from "./fixtures/explanation-en.json";
import { AiError } from "../errors";
import { parseJsonResponse } from "../geminiClient";
import type { z } from "zod";
import {
  ExplanationResponseSchema,
  ModelEstimatePer100gSchema,
  RecognitionResponseSchema,
  toGeminiResponseSchema,
} from "../schemas";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function invalidDetail(payload: unknown, schema: z.ZodType = RecognitionResponseSchema): string | undefined {
  try {
    parseJsonResponse(JSON.stringify(payload), schema);
  } catch (e) {
    expect(e).toBeInstanceOf(AiError);
    expect((e as AiError).kind).toBe("invalid_response");
    return (e as AiError).detail;
  }
  throw new Error("expected invalid_response");
}

describe("RecognitionResponseSchema", () => {
  test("the fixture parses, and null per-100 g values stay null (never 0)", () => {
    const r = parseJsonResponse(JSON.stringify(recognitionFixture), RecognitionResponseSchema);
    expect(r.dishNameEn).toBe("Toor dal");
    expect(r.per100g.potassium_mg).toBeNull();
    expect(r.per100g.calcium_mg).toBeNull();
    expect(r.per100g.sodium_mg).toBe(230);
  });

  test("a missing field is invalid_response, not a default", () => {
    const { per100g: _drop, ...noEstimate } = clone(recognitionFixture);
    expect(invalidDetail(noEstimate)).toMatch(/^schema:per100g:/);

    const noPotassium = clone(recognitionFixture) as { per100g: Record<string, unknown> };
    delete noPotassium.per100g.potassium_mg;
    expect(invalidDetail(noPotassium)).toMatch(/^schema:per100g\.potassium_mg:/);

    const { dishNameEn: _name, ...noName } = clone(recognitionFixture);
    expect(invalidDetail(noName)).toMatch(/^schema:dishNameEn:/);
  });

  test("wrong types are rejected", () => {
    expect(invalidDetail({ ...clone(recognitionFixture), portionGrams: "180 g" })).toMatch(/^schema:portionGrams:/);
    const stringMg = clone(recognitionFixture);
    (stringMg.per100g as Record<string, unknown>).sodium_mg = "230";
    expect(invalidDetail(stringMg)).toMatch(/^schema:per100g\.sodium_mg:/);
    expect(invalidDetail({ ...clone(recognitionFixture), alternativeNames: "dal" })).toMatch(
      /^schema:alternativeNames:/
    );
  });

  test("null handling: nullable fields accept null, required strings do not", () => {
    const allNull = clone(recognitionFixture);
    for (const k of Object.keys(allNull.per100g)) (allNull.per100g as Record<string, unknown>)[k] = null;
    const parsed = RecognitionResponseSchema.parse({ ...allNull, portionGrams: null, dishNameGu: null });
    expect(parsed.portionGrams).toBeNull();
    expect(parsed.dishNameGu).toBeNull();
    expect(invalidDetail({ ...clone(recognitionFixture), dishNameEn: null })).toMatch(/^schema:dishNameEn:/);
  });

  test("physically impossible or negative values are rejected", () => {
    const negative = clone(recognitionFixture);
    negative.per100g.sodium_mg = -1;
    expect(invalidDetail(negative)).toMatch(/^schema:per100g\.sodium_mg:/);
    const tooMuchFat = clone(recognitionFixture);
    tooMuchFat.per100g.fat_g = 120;
    expect(invalidDetail(tooMuchFat)).toMatch(/^schema:per100g\.fat_g:/);
    expect(invalidDetail({ ...clone(recognitionFixture), alternativeNames: ["a", "b", "c", "d", "e", "f"] })).toMatch(
      /^schema:alternativeNames:/
    );
  });

  test("has no verdict, level, score or confidence field", () => {
    const text = JSON.stringify(toGeminiResponseSchema(RecognitionResponseSchema));
    for (const banned of [
      "overallSafetyFlag",
      "Level",
      "score",
      "confidence",
      "safe",
      "oxalate",
      "purine",
      "dialysis",
    ]) {
      expect(text).not.toContain(banned);
    }
  });

  test("the Gemini schema marks every estimate value nullable and required, with its unit", () => {
    const json = toGeminiResponseSchema(RecognitionResponseSchema) as {
      required: string[];
      properties: Record<string, { required?: string[]; properties?: Record<string, Record<string, unknown>> }>;
    };
    expect(json.required).toEqual(expect.arrayContaining(["dishNameEn", "portionGrams", "per100g"]));
    const per100g = json.properties.per100g;
    expect(per100g.required?.sort()).toEqual(Object.keys(ModelEstimatePer100gSchema.shape).sort());
    const k = per100g.properties!.potassium_mg;
    expect(k.nullable).toBe(true);
    expect(k.description).toMatch(/milligrams \(mg\).*per 100 g/);
    expect(per100g.properties!.kcal.description).toMatch(/kcal/);
    expect(per100g.properties!.protein_g.description).toMatch(/grams \(g\)/);
    expect(JSON.stringify(json)).not.toContain("additionalProperties");
  });
});

describe("ExplanationResponseSchema", () => {
  test("the fixture parses", () => {
    expect(parseJsonResponse(JSON.stringify(explanationFixture), ExplanationResponseSchema).text).toMatch(/potassium/);
  });

  test("missing, empty, null and wrong-typed text are invalid_response", () => {
    expect(invalidDetail({}, ExplanationResponseSchema)).toMatch(/^schema:text:/);
    expect(invalidDetail({ text: "   " }, ExplanationResponseSchema)).toMatch(/^schema:text:/);
    expect(invalidDetail({ text: null }, ExplanationResponseSchema)).toMatch(/^schema:text:/);
    expect(invalidDetail({ text: 3 }, ExplanationResponseSchema)).toMatch(/^schema:text:/);
  });
});
