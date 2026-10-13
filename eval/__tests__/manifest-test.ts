import manifestJson from "../manifest.json";
import { parseDotEnv } from "../env";
import { parseManifest, portionTruth } from "../manifest";

const validItem = {
  id: "toor-dal",
  name: { en: "Toor dal", gu: "તુવેર દાળ" },
  weightG: 200,
  truth: { per: "100g", potassiumMg: 150, phosphorusMg: 60, sodiumMg: 250, proteinG: 4, kcal: 90 },
  source: "household recipe, weighed 2026-10-12",
  truthQuality: "measured_recipe",
};

describe("parseManifest", () => {
  it("accepts the committed manifest and scales per-100 g truth to the portion", () => {
    const items = parseManifest(manifestJson);
    const banana = items.find((i) => i.id === "smoke-banana");
    expect(banana?.portion.potassiumMg).toBeCloseTo(422.44);
    expect(banana?.bands.overall).toBe("high");
  });

  it("fills defaults and computes bands", () => {
    const [dal] = parseManifest({ version: 1, items: [validItem] });
    expect(dal.photos).toEqual([]);
    expect(dal.portion).toEqual({ potassiumMg: 300, phosphorusMg: 120, sodiumMg: 500, proteinG: 8, kcal: 180 });
    expect(dal.bands).toEqual({ potassium: "high", phosphorus: "medium", sodium: "high", overall: "high" });
  });

  it("accepts an empty item list", () => {
    expect(parseManifest({ version: 1, items: [] })).toEqual([]);
  });

  it("rejects a hand-entered band that disagrees with the truth numbers", () => {
    const wrong = {
      ...validItem,
      expectedBand: { potassium: "low", phosphorus: "medium", sodium: "high", overall: "high" },
    };
    expect(() => parseManifest({ version: 1, items: [wrong] })).toThrow(/expectedBand.potassium is "low"/);
  });

  it("rejects duplicate ids, paths in photo names and non-JPEG photos", () => {
    expect(() => parseManifest({ version: 1, items: [validItem, validItem] })).toThrow(/duplicate id/);
    expect(() => parseManifest({ version: 1, items: [{ ...validItem, photos: [{ file: "../secret.jpg" }] }] })).toThrow(
      /photos/
    );
    expect(() => parseManifest({ version: 1, items: [{ ...validItem, photos: [{ file: "dal.heic" }] }] })).toThrow(
      /photos/
    );
  });

  it("keeps portion truth as entered", () => {
    expect(
      portionTruth({
        weightG: 50,
        truth: { per: "portion", potassiumMg: 1, phosphorusMg: 2, sodiumMg: 3, proteinG: 4, kcal: 5 },
      })
    ).toEqual({ potassiumMg: 1, phosphorusMg: 2, sodiumMg: 3, proteinG: 4, kcal: 5 });
  });
});

describe("parseDotEnv", () => {
  it("reads KEY=value lines, quotes, comments and export", () => {
    const env = parseDotEnv(
      ["# comment", "", "A=1", 'B="two words"', "export C='3'", "D=4 # trailing", "not a line"].join("\n")
    );
    expect(env).toEqual({ A: "1", B: "two words", C: "3", D: "4" });
  });
});
