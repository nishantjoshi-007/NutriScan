import manifestJson from "../manifest.json";
import { parseDotEnv } from "../env";
import { lookupStateOf, parseManifest, per100Truth, portionTruth } from "../manifest";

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

  it("lookupState: optional, as eaten by default, one of the three states", () => {
    const [plain] = parseManifest({ version: 1, items: [validItem] });
    expect(plain.lookupState).toBeUndefined();
    expect(lookupStateOf(plain)).toBe("as_eaten");
    const [dry] = parseManifest({ version: 1, items: [{ ...validItem, lookupState: "dry" }] });
    expect(lookupStateOf(dry)).toBe("dry");
    expect(() => parseManifest({ version: 1, items: [{ ...validItem, lookupState: "raw" }] })).toThrow(/lookupState/);
  });

  it("per100Truth: the truth per 100 g, whichever way the manifest gives it", () => {
    expect(per100Truth({ weightG: 200, truth: { ...validItem.truth, per: "100g" } }).potassiumMg).toBe(150);
    const perPortion = per100Truth({
      weightG: 200,
      truth: { per: "portion", potassiumMg: 300, phosphorusMg: 120, sodiumMg: 500, proteinG: 8, kcal: 180 },
    });
    expect(perPortion).toEqual({ potassiumMg: 150, phosphorusMg: 60, sodiumMg: 250, proteinG: 4, kcal: 90 });
  });

  it("the committed lookup reference items are database truth per 100 g with a state and no photo", () => {
    const items = parseManifest(manifestJson).filter((i) => i.tags.includes("lookup"));
    expect(items.length).toBeGreaterThanOrEqual(2);
    for (const item of items) {
      expect(item.truthQuality).toBe("database");
      expect(item.truth.per).toBe("100g");
      expect(item.photos).toEqual([]);
      expect(item.packaged).toBeUndefined();
      expect(item.source).toMatch(/FDC \d+/);
      expect(["dry", "cooked"]).toContain(item.lookupState);
    }
    const dry = items.find((i) => i.id === "lookup-mung-dry");
    const cooked = items.find((i) => i.id === "lookup-mung-cooked");
    // The distinction the items exist for: per 100 g, dry carries several times the cooked potassium.
    expect(dry && cooked && dry.truth.potassiumMg / cooked.truth.potassiumMg).toBeGreaterThan(3);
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

const packagedItem = {
  id: "cheese",
  name: { en: "Cheese slices", gu: "ચીઝ" },
  weightG: 21,
  truth: { per: "100g", potassiumMg: 200, phosphorusMg: 700, sodiumMg: 1400, proteinG: 18, kcal: 320 },
  source: "synthetic label",
  truthQuality: "label",
  packaged: {
    barcode: "2001234005678",
    productName: "Cheese slices",
    ingredientsText: "Cheese, water, sodium phosphate",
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
  },
};

describe("parseManifest packaged items", () => {
  it("accepts a packaged item and defaults hideKeys to K, P and Mg", () => {
    const [cheese] = parseManifest({ version: 1, items: [packagedItem] });
    expect(cheese.packaged?.hideKeys).toEqual(["potassium_mg", "phosphorus_mg", "magnesium_mg"]);
    expect(cheese.packaged?.brand).toBeUndefined();
  });

  it("keeps explicit hideKeys and rejects empty or unknown ones", () => {
    const withKeys = (hideKeys: unknown[]) => ({
      version: 1,
      items: [{ ...packagedItem, packaged: { ...packagedItem.packaged, hideKeys } }],
    });
    expect(parseManifest(withKeys(["sodium_mg"]))[0].packaged?.hideKeys).toEqual(["sodium_mg"]);
    expect(() => parseManifest(withKeys([]))).toThrow(/hideKeys/);
    expect(() => parseManifest(withKeys(["iron_mg"]))).toThrow(/hideKeys/);
  });

  it("rejects a bad barcode", () => {
    for (const barcode of ["12345", "20012340056789012", "20012A4005678"]) {
      expect(() =>
        parseManifest({ version: 1, items: [{ ...packagedItem, packaged: { ...packagedItem.packaged, barcode } }] })
      ).toThrow(/barcode/);
    }
  });

  it("rejects a label with a missing key or a negative value", () => {
    const { magnesium_mg: _omit, ...partial } = packagedItem.packaged.labelPer100g;
    expect(() =>
      parseManifest({
        version: 1,
        items: [{ ...packagedItem, packaged: { ...packagedItem.packaged, labelPer100g: partial } }],
      })
    ).toThrow(/magnesium_mg/);
    expect(() =>
      parseManifest({
        version: 1,
        items: [
          {
            ...packagedItem,
            packaged: { ...packagedItem.packaged, labelPer100g: { ...packagedItem.packaged.labelPer100g, fat_g: -1 } },
          },
        ],
      })
    ).toThrow(/fat_g/);
  });

  it("reports a truth that disagrees with the label, and a non-label truthQuality", () => {
    const off = { ...packagedItem, truth: { ...packagedItem.truth, sodiumMg: 900 } };
    expect(() => parseManifest({ version: 1, items: [off] })).toThrow(/truth sodium/);
    expect(() => parseManifest({ version: 1, items: [{ ...packagedItem, truthQuality: "database" }] })).toThrow(
      /truthQuality "label"/
    );
  });

  it("accepts truth per portion that matches the scaled label", () => {
    const portion = {
      ...packagedItem,
      truth: { per: "portion", potassiumMg: 42, phosphorusMg: 147, sodiumMg: 294, proteinG: 3.78, kcal: 67.2 },
    };
    expect(() => parseManifest({ version: 1, items: [portion] })).not.toThrow();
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
