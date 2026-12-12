import barcodeService, {
  additiveCheckText,
  additiveCodesOf,
  categoryOf,
  BarcodeLookupError,
  OFF_PRODUCT_URL,
  OFF_USER_AGENT,
  combineLabelAndEstimate,
  labelsAgree,
  mapEstimatedNutriments,
  mapLabelNutriments,
  mapNutriments,
  mergeLabelLayers,
} from "../barcodeService";
import { config } from "../../config";

const realFetch = global.fetch;
const mockFetch = jest.fn();

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

const cheese = {
  code: "0021000604113",
  status: 1,
  status_verbose: "product found",
  product: {
    product_name: "American slices",
    brands: "Kraft Singles, Kraft",
    serving_quantity: "19",
    serving_quantity_unit: "g",
    ingredients_text: "Milk, whey, salt, sodium phosphate, lactic acid",
    nutriments: {
      "energy-kcal_100g": 316,
      proteins_100g: 15.8,
      carbohydrates_100g: 10.5,
      fat_100g: 21,
      potassium_100g: 0.211,
      sodium_100g: 1.21,
      salt_100g: 3.025,
      calcium_100g: 1.368,
      // phosphorus and magnesium deliberately missing (US labels rarely list them)
    },
  },
};

/** The label numbers of `cheese` with their sources: label where printed, unknown elsewhere. */
const cheeseLabel = {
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

function withEstimate(estimate: unknown) {
  return { ...cheese, product: { ...cheese.product, nutriments_estimated: estimate } };
}

beforeEach(() => {
  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

async function lookupError(code: string, timeoutMs?: number): Promise<BarcodeLookupError> {
  try {
    await barcodeService.lookup(code, timeoutMs ? { timeoutMs } : undefined);
  } catch (error) {
    return error as BarcodeLookupError;
  }
  throw new Error("expected lookup to throw");
}

describe("barcodeService.lookup", () => {
  test("found, label only: maps OFF fields to the app shape, minerals g → mg, missing values unknown", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(cheese));
    const product = await barcodeService.lookup("0021000604113");

    expect(product).toEqual({
      code: "0021000604113",
      name: "American slices",
      brand: "Kraft Singles",
      per100g: cheeseLabel,
      per100gAmounts: {
        kcal: 316,
        protein_g: 15.8,
        carbs_g: 10.5,
        fat_g: 21,
        potassium_mg: 211,
        phosphorus_mg: null,
        sodium_mg: 1210,
        calcium_mg: 1368,
        magnesium_mg: null,
      },
      servingGrams: 19,
      ingredientsText: "Milk, whey, salt, sodium phosphate, lactic acid",
      quantityText: null,
      category: null,
      additiveCodes: [],
      source: "openfoodfacts",
      dataSources: ["openfoodfacts"],
    });
  });

  test("reads the package size, the most specific English category and the additive codes (D-062)", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({
        status: 1,
        product: {
          product_name: "Toasted oat cereal",
          quantity: "18 oz (510 g)",
          categories_tags: ["en:plant-based-foods", "en:breakfasts", "fr:cereales", "en:breakfast-cereals"],
          additives_tags: ["en:e340", "en:e340iii", "en:e160b", "junk", 7],
          nutriments: { "energy-kcal_100g": 380 },
        },
      })
    );
    const product = await barcodeService.lookup("0016000275287");
    expect(product.quantityText).toBe("18 oz (510 g)");
    expect(product.category).toBe("Breakfast cereals");
    // Base E-numbers only, once each: what the phosphate check reads.
    expect(product.additiveCodes).toEqual(["E340", "E160"]);
    // No ingredient list: only the phosphate code is kept, so the flag can be raised but never read "none listed".
    expect(additiveCheckText(product)).toEqual(["E340"]);
  });

  test("odd tag fields are ignored, never an error", () => {
    expect(categoryOf("en:cheeses")).toBeNull();
    expect(categoryOf(["fr:fromages", 3, null])).toBeNull();
    expect(categoryOf(["en:cheeses<script>"])).toBeNull();
    expect(additiveCodesOf({ a: 1 })).toEqual([]);
    expect(additiveCodesOf(["en:e12", "en:e12345", "e340"])).toEqual([]);
    expect(additiveCheckText({ ingredientsText: "Milk, salt", additiveCodes: ["E339", "E330"] })).toEqual([
      "Milk, salt",
      "E339, E330",
    ]);
    // Codes without a phosphate and no ingredient list: nothing to check, so the flag stays unknown.
    expect(additiveCheckText({ ingredientsText: null, additiveCodes: ["E330", "E160"] })).toEqual([]);
    expect(additiveCheckText({ ingredientsText: "  ", additiveCodes: ["E330"] })).toEqual([]);
    expect(additiveCheckText({ ingredientsText: null, additiveCodes: ["E330", "E451"] })).toEqual(["E451"]);
  });

  test("sends OFF's custom User-Agent and asks only for the fields it reads", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(cheese));
    await barcodeService.lookup("0021000604113");

    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url.startsWith(`${OFF_PRODUCT_URL}/0021000604113.json?fields=`)).toBe(true);
    expect(url).toContain("nutriments");
    expect(url).toContain("nutriments_estimated");
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe(OFF_USER_AGENT);
    expect(init.signal).toBeDefined();
  });

  test("prefers the English name and ingredients when OFF has them", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({
        status: 1,
        product: {
          product_name: "Pâte à tartiner",
          product_name_en: "Hazelnut spread",
          ingredients_text: "Sucre, huile de palme",
          ingredients_text_en: "Sugar, palm oil",
          nutriments: {},
        },
      })
    );
    const product = await barcodeService.lookup("3017620422003");
    expect(product.name).toBe("Hazelnut spread");
    expect(product.ingredientsText).toBe("Sugar, palm oil");
    expect(product.brand).toBeNull();
    expect(product.servingGrams).toBeNull();
    expect(Object.values(product.per100gAmounts).every((v) => v === null)).toBe(true);
    expect(Object.values(product.per100g).every((v) => v.source === "unknown" && v.amount === null)).toBe(true);
  });

  test("not found: HTTP 404", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ status: 0, status_verbose: "product not found" }, 404));
    const error = await lookupError("0021000658963");
    expect(error).toBeInstanceOf(BarcodeLookupError);
    expect(error.kind).toBe("not_found");
  });

  test("not found: status 0 in a 200 body", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ code: "00000017", status: 0, status_verbose: "no code" }));
    expect((await lookupError("00000017")).kind).toBe("not_found");
  });

  test("not found without a request for something that is not a product barcode", async () => {
    expect((await lookupError("https://example.com")).kind).toBe("not_found");
    expect((await lookupError("1234")).kind).toBe("not_found");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test("salt only: sodium_mg = salt_100g / 2.5 × 1000", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ status: 1, product: { nutriments: { salt_100g: 1.25 } } }));
    const product = await barcodeService.lookup("5000159484695");
    expect(product.per100g.sodium_mg).toEqual({ amount: 500, source: "label" });
  });

  test("label + OFF estimate: the estimate fills the gaps (g → mg), sourced off_estimate", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(withEstimate({ phosphorus_100g: 0.155896, magnesium_100g: 0.065, water_100g: 1.4 }))
    );
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g).toEqual({
      ...cheeseLabel,
      phosphorus_mg: { amount: 155.896, source: "off_estimate" },
      magnesium_mg: { amount: 65, source: "off_estimate" },
    });
    expect(product.per100gAmounts.phosphorus_mg).toBe(155.896);
    expect(product.per100gAmounts.magnesium_mg).toBe(65);
  });

  test("an OFF estimate never overrides a label value", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(
        withEstimate({
          "energy-kcal_100g": 400,
          proteins_100g: 30,
          potassium_100g: 0.9,
          sodium_100g: 0.2,
          calcium_100g: 0.1,
        })
      )
    );
    const product = await barcodeService.lookup("0021000604113");
    // Every printed value stays the label's; nothing printed was missing except P and Mg, and the estimate has neither.
    expect(product.per100g).toEqual(cheeseLabel);
  });

  test("estimate sodium from salt follows the label rule (salt / 2.5), only when the label has neither", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ status: 1, product: { nutriments: { proteins_100g: 2 }, nutriments_estimated: { salt_100g: 1 } } })
    );
    const product = await barcodeService.lookup("5000159484695");
    expect(product.per100g.sodium_mg).toEqual({ amount: 400, source: "off_estimate" });
    expect(product.per100g.protein_g).toEqual({ amount: 2, source: "label" });
  });

  test("a malformed estimate block is ignored, never a failed lookup", async () => {
    for (const block of ["none", 42, ["phosphorus_100g", 0.2], null]) {
      mockFetch.mockResolvedValueOnce(jsonResponse(withEstimate(block)));
      const product = await barcodeService.lookup("0021000604113");
      expect(product.per100g).toEqual(cheeseLabel);
    }
    // Unreadable or impossible values inside a well-formed block are dropped one by one.
    mockFetch.mockResolvedValueOnce(
      jsonResponse(withEstimate({ phosphorus_100g: "lots", magnesium_100g: 250, potassium_100g: -1 }))
    );
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.phosphorus_mg).toEqual({ amount: null, source: "unknown" });
    expect(product.per100g.magnesium_mg).toEqual({ amount: null, source: "unknown" });
  });

  test("mapEstimatedNutriments drops values beyond the physical limit per 100 g", () => {
    const mapped = mapEstimatedNutriments({ "energy-kcal_100g": 950, proteins_100g: 101, phosphorus_100g: 0.3 });
    expect(mapped.kcal).toBeNull();
    expect(mapped.protein_g).toBeNull();
    expect(mapped.phosphorus_mg).toBe(300);
    expect(Object.values(mapEstimatedNutriments(undefined)).every((v) => v === null)).toBe(true);
  });

  test("sodium wins over salt when both are given", () => {
    expect(mapNutriments({ sodium_100g: 0.4, salt_100g: 3 }).sodium_mg).toBe(400);
  });

  test("negative, non-numeric and empty values are null, never 0", () => {
    const mapped = mapNutriments({ potassium_100g: -1, phosphorus_100g: "abc", calcium_100g: "", sodium_100g: null });
    expect(mapped.potassium_mg).toBeNull();
    expect(mapped.phosphorus_mg).toBeNull();
    expect(mapped.calcium_mg).toBeNull();
    expect(mapped.sodium_mg).toBeNull();
  });

  test("a serving given in ml has no gram weight", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ status: 1, product: { serving_quantity: 250, serving_quantity_unit: "ml", nutriments: {} } })
    );
    expect((await barcodeService.lookup("5449000000996")).servingGrams).toBeNull();
  });

  test("timeout: the request is aborted and reported as network", async () => {
    mockFetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            const abort = new Error("aborted");
            abort.name = "AbortError";
            reject(abort);
          });
        })
    );
    const error = await lookupError("0021000604113", 5);
    expect(error.kind).toBe("network");
  });

  test("no connection: fetch rejects → network", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect((await lookupError("0021000604113")).kind).toBe("network");
  });

  test("server error or rate limit → network", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({}, 503));
    expect((await lookupError("0021000604113")).kind).toBe("network");
    mockFetch.mockResolvedValueOnce(jsonResponse({}, 429));
    expect((await lookupError("0021000604113")).kind).toBe("network");
  });

  test("malformed JSON → invalid_response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError("Unexpected token < in JSON")),
    });
    expect((await lookupError("0021000604113")).kind).toBe("invalid_response");
  });

  test("JSON of the wrong shape → invalid_response", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(["not", "an", "object"]));
    expect((await lookupError("0021000604113")).kind).toBe("invalid_response");
    mockFetch.mockResolvedValueOnce(jsonResponse({ status: 1 }));
    expect((await lookupError("0021000604113")).kind).toBe("invalid_response");
    mockFetch.mockResolvedValueOnce(jsonResponse({ status: 1, product: { nutriments: "none" } }));
    expect((await lookupError("0021000604113")).kind).toBe("invalid_response");
  });
});

describe("barcodeService energy in kJ and sanity caps", () => {
  const withNutriments = (nutriments: Record<string, unknown>, estimated?: unknown) => ({
    ...cheese,
    product: {
      ...cheese.product,
      nutriments,
      ...(estimated !== undefined ? { nutriments_estimated: estimated } : {}),
    },
  });

  test("a kJ-only label gives kcal from energy-kj_100g ÷ 4.184, as a label value", async () => {
    // 1,322 kJ ÷ 4.184 = 315.97 → 316.0 kcal. No AI is needed for energy.
    mockFetch.mockResolvedValueOnce(
      jsonResponse(withNutriments({ "energy-kj_100g": 1322, proteins_100g: 15.8 }, { "energy-kcal_100g": 200 }))
    );
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.kcal).toEqual({ amount: 316, source: "label" });
  });

  test("energy_100g counts as kJ only when energy_unit says so; kcal wins when printed", () => {
    expect(mapNutriments({ energy_100g: 418.4, energy_unit: "kJ" }).kcal).toBe(100);
    expect(mapNutriments({ energy_100g: 418.4 }).kcal).toBeNull();
    expect(mapNutriments({ energy_100g: 100, energy_unit: "kcal" }).kcal).toBeNull();
    expect(mapNutriments({ "energy-kcal_100g": 120, "energy-kj_100g": 1322 }).kcal).toBe(120);
  });

  test("a 450,000 mg potassium label value (a contributor's unit error) is unknown, never shown", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(withNutriments({ ...cheese.product.nutriments, potassium_100g: 450 }))
    );
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.potassium_mg).toEqual({ amount: null, source: "unknown" });
    expect(product.per100gAmounts.potassium_mg).toBeNull();
    // The rest of the label is untouched.
    expect(product.per100g.sodium_mg).toEqual({ amount: 1210, source: "label" });
  });

  test("an over-cap label value is filled by OFF's estimate when that one is plausible", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(withNutriments({ ...cheese.product.nutriments, potassium_100g: 450 }, { potassium_100g: 0.2 }))
    );
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.potassium_mg).toEqual({ amount: 200, source: "off_estimate" });
  });

  test("caps per 100 g: sodium 39,500, K 20,000, P 5,000, Ca 10,000, Mg 5,000 mg; 900 kcal", () => {
    const over = mapLabelNutriments({
      sodium_100g: 39.6,
      potassium_100g: 20.1,
      phosphorus_100g: 5.1,
      calcium_100g: 10.1,
      magnesium_100g: 5.1,
      "energy-kcal_100g": 901,
    });
    expect(Object.values(over).every((v) => v === null)).toBe(true);
    const atCap = mapLabelNutriments({
      sodium_100g: 39.5,
      potassium_100g: 20,
      phosphorus_100g: 5,
      calcium_100g: 10,
      magnesium_100g: 5,
      "energy-kcal_100g": 900,
    });
    expect(atCap).toMatchObject({
      sodium_mg: 39_500,
      potassium_mg: 20_000,
      phosphorus_mg: 5_000,
      calcium_mg: 10_000,
      magnesium_mg: 5_000,
      kcal: 900,
    });
    // Salt-only labels go through the same sodium cap (100 g salt = 40,000 mg sodium, over it).
    expect(mapLabelNutriments({ salt_100g: 100 }).sodium_mg).toBeNull();
  });

  test("protein + carbs + fat over 105 g makes all three unknown; up to 105 g is kept", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(
        withNutriments({ ...cheese.product.nutriments, proteins_100g: 40, carbohydrates_100g: 50, fat_100g: 20 })
      )
    );
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.protein_g).toEqual({ amount: null, source: "unknown" });
    expect(product.per100g.carbs_g).toEqual({ amount: null, source: "unknown" });
    expect(product.per100g.fat_g).toEqual({ amount: null, source: "unknown" });
    expect(product.per100g.kcal).toEqual({ amount: 316, source: "label" });

    expect(mapLabelNutriments({ proteins_100g: 40, carbohydrates_100g: 45, fat_100g: 20 })).toMatchObject({
      protein_g: 40,
      carbs_g: 45,
      fat_g: 20,
    });
  });

  test("an OFF-estimated macro that breaks the merged sum is dropped; the label's macros stay", () => {
    const merged = combineLabelAndEstimate(
      { ...mapNutriments({}), protein_g: 30, carbs_g: 60 },
      { ...mapNutriments({}), fat_g: 30 }
    );
    expect(merged.protein_g).toEqual({ amount: 30, source: "label" });
    expect(merged.carbs_g).toEqual({ amount: 60, source: "label" });
    expect(merged.fat_g).toEqual({ amount: null, source: "unknown" });
  });
});

describe("barcodeService with USDA FoodData Central as the second source", () => {
  const realKey = config.fdc.apiKey;
  const fdcRow = (nutrientId: number, unitName: string, value: number, derivationCode = "LCCS") => ({
    nutrientId,
    unitName,
    value,
    derivationCode,
  });
  /** The same cheese as USDA has it: potassium near OFF's, phosphorus (from the % Daily Value) where OFF has a gap. */
  const usdaCheese = {
    dataType: "Branded",
    gtinUpc: "021000604113",
    publishedDate: "2025-01-01",
    description: "AMERICAN SLICES",
    brandName: "KRAFT",
    foodCategory: "Cheese",
    packageWeight: "12 oz/340 g",
    servingSize: 21,
    servingSizeUnit: "g",
    ingredients: "MILK, WHEY, SODIUM PHOSPHATE, SALT.",
    foodNutrients: [
      fdcRow(1008, "KCAL", 310),
      fdcRow(1003, "G", 16),
      fdcRow(1092, "MG", 230),
      fdcRow(1091, "MG", 620, "LCCD"),
      fdcRow(1093, "MG", 1100),
    ],
  };
  type Answer = Response | Error | (() => Promise<Response>);
  /** Each source answers by host, whatever the order of the two requests. */
  function route(answers: { off: Answer; usda: Answer }) {
    mockFetch.mockImplementation((url: string) => {
      const answer = url.startsWith(OFF_PRODUCT_URL) ? answers.off : answers.usda;
      if (answer instanceof Error) return Promise.reject(answer);
      return typeof answer === "function" ? answer() : Promise.resolve(answer);
    });
  }
  const usdaCalls = () => mockFetch.mock.calls.filter(([url]) => String(url).startsWith(config.fdc.searchUrl));
  const offNotFound = jsonResponse({ status: 0, status_verbose: "product not found" }, 404);
  const usdaWith = (over: object) => jsonResponse({ foods: [{ ...usdaCheese, ...over }] });
  const usdaFound = usdaWith({});
  const usdaEmpty = jsonResponse({ foods: [] });
  /** An OFF label with all nine values, a serving and an ingredient list. */
  const completeOff = (over: object = {}) =>
    jsonResponse({
      status: 1,
      product: {
        ...cheese.product,
        nutriments: { ...cheese.product.nutriments, phosphorus_100g: 0.5, magnesium_100g: 0.027, ...over },
      },
    });

  beforeEach(() => {
    config.fdc.apiKey = "test-data-gov-key";
  });
  afterEach(() => {
    config.fdc.apiKey = realKey;
  });

  test("OFF has the product: USDA fills the empty slots; near values keep OFF's; % Daily Value is an estimate", async () => {
    route({ off: jsonResponse(withEstimate({ phosphorus_100g: 0.5, magnesium_100g: 0.027 })), usda: usdaFound });
    const product = await barcodeService.lookup("0021000604113");

    // Within 20 %: OFF's own label values stay (sodium 1210 vs 1100, potassium 211 vs 230).
    expect(product.per100g.sodium_mg).toEqual({ amount: 1210, source: "label" });
    expect(product.per100g.potassium_mg).toEqual({ amount: 211, source: "label" });
    expect(product.per100g.kcal).toEqual({ amount: 316, source: "label" });
    // The gap: USDA's value wins over OFF's ingredient-based estimate (500), marked as worked out from the % DV.
    expect(product.per100g.phosphorus_mg).toEqual({ amount: 620, source: "label_dv" });
    // What neither label has still comes from OFF's estimate.
    expect(product.per100g.magnesium_mg).toEqual({ amount: 27, source: "off_estimate" });
    expect(product.per100gAmounts.phosphorus_mg).toBe(620);
    // OFF's name, brand, serving and ingredient list stay; USDA adds the package size and category OFF lacks.
    expect(product).toMatchObject({
      name: "American slices",
      brand: "Kraft Singles",
      servingGrams: 19,
      ingredientsText: "Milk, whey, salt, sodium phosphate, lactic acid",
      quantityText: "12 oz/340 g",
      category: "Cheese",
      source: "openfoodfacts",
      dataSources: ["openfoodfacts", "usda"],
    });
  });

  test("a printed USDA value that fills a gap is a label value, not an estimate", async () => {
    route({
      off: jsonResponse(cheese),
      usda: usdaWith({ foodNutrients: [fdcRow(1008, "KCAL", 310), fdcRow(1091, "MG", 620, "LCSA")] }),
    });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.phosphorus_mg).toEqual({ amount: 620, source: "label" });
  });

  test("OFF has no ingredient list or serving: USDA's are used, so the additive check has text to read", async () => {
    route({
      off: jsonResponse({ status: 1, product: { product_name: "Slices", nutriments: { sodium_100g: 1.2 } } }),
      usda: usdaFound,
    });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.ingredientsText).toBe("MILK, WHEY, SODIUM PHOSPHATE, SALT.");
    expect(product.servingGrams).toBe(21);
    expect(product.brand).toBe("Kraft");
    expect(additiveCheckText(product)).toEqual(["MILK, WHEY, SODIUM PHOSPHATE, SALT."]);
    expect(product.per100g.sodium_mg).toEqual({ amount: 1200, source: "label" });
    expect(product.per100g.potassium_mg).toEqual({ amount: 230, source: "label" });
  });

  test("the labels conflict on a mineral: the higher value is shown, and USDA is credited", async () => {
    const bad = {
      status: 1,
      product: { product_name: "Slices", nutriments: { "energy-kcal_100g": 316, sodium_100g: 0.00121 } },
    };
    route({ off: jsonResponse(bad), usda: usdaFound });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.sodium_mg).toEqual({ amount: 1100, source: "label" });
    expect(product.dataSources).toEqual(["openfoodfacts", "usda"]);
  });

  test("a complete OFF label is still checked against USDA: a far-too-low mineral is corrected", async () => {
    // All nine values, a serving and ingredients, but sodium is a gram figure stored as milligrams.
    route({ off: completeOff({ sodium_100g: 0.00121, salt_100g: 0.003 }), usda: usdaFound });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.sodium_mg).toEqual({ amount: 1100, source: "label" });
    // A conflicting value from the % Daily Value replaces OFF's too, and says what it is.
    expect(product.per100g.phosphorus_mg).toEqual({ amount: 620, source: "label_dv" });
    expect(product.per100g.potassium_mg).toEqual({ amount: 211, source: "label" });
    expect(product.dataSources).toEqual(["openfoodfacts", "usda"]);
  });

  test("USDA answers but adds nothing: only Open Food Facts is credited", async () => {
    route({
      off: completeOff({ phosphorus_100g: 0.62 }),
      usda: usdaWith({ foodCategory: undefined, packageWeight: undefined }),
    });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.phosphorus_mg).toEqual({ amount: 620, source: "label" });
    expect(product.dataSources).toEqual(["openfoodfacts"]);
    expect(usdaCalls()).toHaveLength(1);
  });

  test("a complete OFF label that lacks only the ingredient list takes USDA's", async () => {
    const noIngredients = {
      status: 1,
      product: {
        ...cheese.product,
        ingredients_text: undefined,
        nutriments: { ...cheese.product.nutriments, phosphorus_100g: 0.62, magnesium_100g: 0.027 },
      },
    };
    route({ off: jsonResponse(noIngredients), usda: usdaWith({ foodCategory: undefined, packageWeight: undefined }) });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.ingredientsText).toBe("MILK, WHEY, SODIUM PHOSPHATE, SALT.");
    expect(product.servingGrams).toBe(19);
    expect(product.dataSources).toEqual(["openfoodfacts", "usda"]);
  });

  test("the labels disagree on energy: nothing of the USDA record is used, numbers or text", async () => {
    const other = { foodNutrients: [fdcRow(1008, "KCAL", 120), fdcRow(1091, "MG", 620), fdcRow(1093, "MG", 1300)] };
    route({
      off: jsonResponse({
        status: 1,
        product: { product_name: "Slices", nutriments: { "energy-kcal_100g": 316, sodium_100g: 1.21 } },
      }),
      usda: usdaWith(other),
    });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g.phosphorus_mg).toEqual({ amount: null, source: "unknown" });
    expect(product.per100g.sodium_mg).toEqual({ amount: 1210, source: "label" });
    expect(product.per100g.kcal).toEqual({ amount: 316, source: "label" });
    // The serving, ingredient list, brand, size and category would come from the wrong product.
    expect(product).toMatchObject({
      servingGrams: null,
      ingredientsText: null,
      brand: null,
      quantityText: null,
      category: null,
      dataSources: ["openfoodfacts"],
    });
    expect(additiveCheckText(product)).toEqual([]);
  });

  test("the labels disagree on energy and OFF's mineral is far below USDA's: it is unknown, not an exact low value", async () => {
    const off = {
      status: 1,
      product: {
        product_name: "Slices",
        nutriments: { "energy-kcal_100g": 316, sodium_100g: 0.00121, potassium_100g: 0.211 },
        nutriments_estimated: { sodium_100g: 0.9 },
      },
    };
    route({
      off: jsonResponse(off),
      usda: usdaWith({ foodNutrients: [fdcRow(1008, "KCAL", 120), fdcRow(1093, "MG", 1100), fdcRow(1092, "MG", 400)] }),
    });
    const product = await barcodeService.lookup("0021000604113");
    // Sodium 1.21 mg against 1100: in doubt, so OFF's own estimate (an estimate, shown with "≈") stands in.
    expect(product.per100g.sodium_mg).toEqual({ amount: 900, source: "off_estimate" });
    // Potassium 211 against 400 is under double: another recipe explains it, the label value stays.
    expect(product.per100g.potassium_mg).toEqual({ amount: 211, source: "label" });
    expect(product.dataSources).toEqual(["openfoodfacts"]);
  });

  test("USDA has nothing or fails: the OFF product is returned unchanged", async () => {
    for (const usda of [usdaEmpty, jsonResponse({}, 403), new TypeError("Network request failed")]) {
      route({ off: jsonResponse(cheese), usda });
      const product = await barcodeService.lookup("0021000604113");
      expect(product.per100g).toEqual(cheeseLabel);
      expect(product.dataSources).toEqual(["openfoodfacts"]);
    }
  });

  test("a USDA record for another barcode is ignored", async () => {
    route({ off: jsonResponse(cheese), usda: usdaWith({ gtinUpc: "044000032029" }) });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g).toEqual(cheeseLabel);
    expect(product.dataSources).toEqual(["openfoodfacts"]);
  });

  test("USDA is slow: the OFF product is shown after the grace period and the USDA request is cancelled", async () => {
    let usdaSignal: AbortSignal | undefined;
    mockFetch.mockImplementation((url: string, init: RequestInit) => {
      if (url.startsWith(OFF_PRODUCT_URL)) return Promise.resolve(jsonResponse(cheese));
      usdaSignal = init.signal ?? undefined;
      // Never answers; ends only when cancelled.
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(Object.assign(new Error("Aborted"), { name: "AbortError" }))
        );
      });
    });
    const started = Date.now();
    const product = await barcodeService.lookup("0021000604113", { usdaGraceMs: 40 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(usdaSignal?.aborted).toBe(true);
    expect(product.per100g).toEqual(cheeseLabel);
    expect(product.dataSources).toEqual(["openfoodfacts"]);
  });

  test("the grace period defaults to 3 s, well under the USDA request's own timeout", () => {
    expect(config.fdc.graceMs).toBe(3000);
    expect(config.fdc.graceMs).toBeLessThan(config.fdc.timeoutMs);
  });

  test("OFF does not have the product: the USDA record alone is the product", async () => {
    route({ off: offNotFound, usda: usdaFound });
    const product = await barcodeService.lookup("0021000604113", { usdaGraceMs: 0 });
    expect(product).toEqual({
      code: "0021000604113",
      name: "American Slices",
      brand: "Kraft",
      per100g: {
        kcal: { amount: 310, source: "label" },
        protein_g: { amount: 16, source: "label" },
        carbs_g: { amount: null, source: "unknown" },
        fat_g: { amount: null, source: "unknown" },
        potassium_mg: { amount: 230, source: "label" },
        phosphorus_mg: { amount: 620, source: "label_dv" },
        sodium_mg: { amount: 1100, source: "label" },
        calcium_mg: { amount: null, source: "unknown" },
        magnesium_mg: { amount: null, source: "unknown" },
      },
      per100gAmounts: {
        kcal: 310,
        protein_g: 16,
        carbs_g: null,
        fat_g: null,
        potassium_mg: 230,
        phosphorus_mg: 620,
        sodium_mg: 1100,
        calcium_mg: null,
        magnesium_mg: null,
      },
      servingGrams: 21,
      ingredientsText: "MILK, WHEY, SODIUM PHOSPHATE, SALT.",
      quantityText: "12 oz/340 g",
      category: "Cheese",
      additiveCodes: [],
      source: "usda",
      dataSources: ["usda"],
    });
  });

  test("OFF is down but USDA has the product: the scan still works", async () => {
    route({ off: new TypeError("Network request failed"), usda: usdaFound });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.source).toBe("usda");
    expect(product.per100g.potassium_mg).toEqual({ amount: 230, source: "label" });
  });

  test("neither has it: OFF's error is the error, whatever USDA did", async () => {
    route({ off: offNotFound, usda: usdaEmpty });
    expect((await lookupError("0021000604113")).kind).toBe("not_found");
    route({ off: offNotFound, usda: jsonResponse({}, 429) });
    expect((await lookupError("0021000604113")).kind).toBe("not_found");
    route({ off: jsonResponse({}, 503), usda: usdaEmpty });
    expect((await lookupError("0021000604113")).kind).toBe("network");
    route({ off: jsonResponse(["bad"]), usda: new TypeError("Network request failed") });
    expect((await lookupError("0021000604113")).kind).toBe("invalid_response");
  });

  test("the scanner's barcode type reaches USDA: a UPC-E is asked for as its UPC-A, OFF as scanned", async () => {
    route({ off: offNotFound, usda: usdaWith({ gtinUpc: "042100005264" }) });
    const product = await barcodeService.lookup("04252614", { symbology: "upc_e" });
    expect(product.source).toBe("usda");
    expect(product.code).toBe("04252614");
    expect(String(usdaCalls()[0][0])).toContain("query=042100005264%20");
    expect(mockFetch.mock.calls.some(([url]) => String(url).startsWith(`${OFF_PRODUCT_URL}/04252614.json`))).toBe(true);
  });

  test("no key: USDA is never asked and OFF behaves as before", async () => {
    config.fdc.apiKey = undefined;
    route({ off: jsonResponse(cheese), usda: usdaFound });
    const product = await barcodeService.lookup("0021000604113");
    expect(product.per100g).toEqual(cheeseLabel);
    expect(usdaCalls()).toHaveLength(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test("a code that is not a product barcode asks neither source", async () => {
    expect((await lookupError("ABC-123")).kind).toBe("not_found");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("mergeLabelLayers and labelsAgree", () => {
  const none = {
    kcal: null,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    potassium_mg: null,
    phosphorus_mg: null,
    sodium_mg: null,
    calcium_mg: null,
    magnesium_mg: null,
  };
  const minerals = ["potassium_mg", "phosphorus_mg", "sodium_mg", "calcium_mg", "magnesium_mg"] as const;

  test.each([
    [316, 310, true],
    [20, 45, true],
    // The 30 kcal floor, at its edge.
    [10, 40, true],
    [10, 41, false],
    // 25 % of the larger value, at its edge: 400 allows 100, 266 allows 66.5, 267 allows 66.75.
    [400, 300, true],
    [400, 299, false],
    [200, 266, true],
    [200, 267, false],
    [316, 120, false],
    [0, 60, false],
  ])("energy %d against %d agrees: %s", (a, b, expected) => {
    expect(labelsAgree({ ...none, kcal: a }, { ...none, kcal: b })).toBe(expected);
    expect(labelsAgree({ ...none, kcal: b }, { ...none, kcal: a })).toBe(expected);
  });

  test("nothing to compare agrees", () => {
    expect(labelsAgree(none, { ...none, kcal: 120 })).toBe(true);
    expect(labelsAgree({ ...none, kcal: 316 }, none)).toBe(true);
    expect(labelsAgree(none, none)).toBe(true);
  });

  test("fills only empty slots; a zero on the first label is a value and stays against a near one", () => {
    const merged = mergeLabelLayers(
      { ...none, sodium_mg: 0, potassium_mg: 211 },
      { ...none, sodium_mg: 10, potassium_mg: 230, phosphorus_mg: 620 }
    );
    expect(merged).toEqual({ ...none, sodium_mg: 0, potassium_mg: 211, phosphorus_mg: 620 });
  });

  // [first label, second label, merged]: over 20 % and at least 25 mg apart takes the higher value.
  const conflicts: [number, number, number][] = [
    [200, 240, 200], // exactly 20 %: rounding
    [200, 241, 241],
    [100, 124, 100], // over 20 % but under 25 mg
    [100, 125, 125],
    [10, 34, 10], // more than triple, but 24 mg: a small number's rounding
    [10, 35, 35],
    [0, 24, 0],
    [0, 382, 382], // a zero typed for a missing value
    [150, 450, 450],
    [0.397, 382, 382], // live shape (044000032029)
    [450, 150, 450], // the first label being the higher one is never lowered
    [241, 200, 241],
  ];
  describe.each(minerals)("agreeing labels, %s", (key) => {
    test.each(conflicts)("%d against %d shows %d", (first, second, merged) => {
      const out = mergeLabelLayers({ ...none, kcal: 471, [key]: first }, { ...none, kcal: 471, [key]: second });
      expect(out).toEqual({ ...none, kcal: 471, [key]: merged });
    });
  });

  // [first label, second label, kept]: against a label that disagrees on energy, nothing is taken, and a
  // first-label mineral under half the second's (and 25 mg below it) becomes unknown.
  const doubts: [number, number, number | null][] = [
    [100, 200, 100], // exactly double: another recipe can explain it
    [100, 201, null],
    [10, 34, 10],
    [10, 35, null],
    [0, 382, null],
    [0.397, 382, null],
    [200, 241, 200], // a conflict between agreeing labels, not a doubt here
    [450, 150, 450],
  ];
  describe.each(minerals)("labels that disagree on energy, %s", (key) => {
    test.each(doubts)("%d against %d keeps %s", (first, second, kept) => {
      const out = mergeLabelLayers({ ...none, kcal: 471, [key]: first }, { ...none, kcal: 120, [key]: second });
      expect(out).toEqual({ ...none, kcal: 471, [key]: kept });
    });
  });

  test("labels that disagree on energy: no empty slot is filled", () => {
    const first = { ...none, kcal: 471, sodium_mg: 300 };
    expect(mergeLabelLayers(first, { ...none, kcal: 120, sodium_mg: 382, potassium_mg: 147, protein_g: 5 })).toEqual(
      first
    );
  });

  test("energy and macros on the first label are never changed, whatever the second says", () => {
    const merged = mergeLabelLayers(
      { ...none, kcal: 100, protein_g: 1, carbs_g: 2, fat_g: 3 },
      { ...none, kcal: 120, protein_g: 20, carbs_g: 30, fat_g: 9 }
    );
    expect(merged).toEqual({ ...none, kcal: 100, protein_g: 1, carbs_g: 2, fat_g: 3 });
  });

  test("a second-label value over its cap is not taken", () => {
    expect(mergeLabelLayers(none, { ...none, sodium_mg: 50_000, potassium_mg: 300 })).toEqual({
      ...none,
      potassium_mg: 300,
    });
  });

  test("second-label macros that break the macro sum are dropped again; minerals are kept", () => {
    const merged = mergeLabelLayers({ ...none, carbs_g: 70, fat_g: 20 }, { ...none, protein_g: 30, potassium_mg: 300 });
    expect(merged).toEqual({ ...none, carbs_g: 70, fat_g: 20, potassium_mg: 300 });
  });
});
