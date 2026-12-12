import barcodeService, {
  additiveCheckText,
  additiveCodesOf,
  categoryOf,
  BarcodeLookupError,
  OFF_PRODUCT_URL,
  OFF_USER_AGENT,
  combineLabelAndEstimate,
  mapEstimatedNutriments,
  mapLabelNutriments,
  mapNutriments,
} from "../barcodeService";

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
