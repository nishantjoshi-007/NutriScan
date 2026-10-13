import barcodeService, { BarcodeLookupError, OFF_PRODUCT_URL, OFF_USER_AGENT, mapNutriments } from "../barcodeService";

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
    // OFF's guesses from the ingredient list must never be used as label numbers.
    nutriments_estimated: { phosphorus_100g: 0.5 },
  },
};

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
  test("found: maps OFF fields to the app shape, minerals g → mg, missing values null", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(cheese));
    const product = await barcodeService.lookup("0021000604113");

    expect(product).toEqual({
      code: "0021000604113",
      name: "American slices",
      brand: "Kraft Singles",
      per100g: {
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
      source: "openfoodfacts",
    });
  });

  test("sends OFF's custom User-Agent and asks only for the fields it reads", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(cheese));
    await barcodeService.lookup("0021000604113");

    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url.startsWith(`${OFF_PRODUCT_URL}/0021000604113.json?fields=`)).toBe(true);
    expect(url).toContain("nutriments");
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
    expect(Object.values(product.per100g).every((v) => v === null)).toBe(true);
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
    expect(product.per100g.sodium_mg).toBe(500);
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
