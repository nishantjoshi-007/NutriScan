import { config } from "../../config";
import fdcBrandedService, {
  FdcLookupError,
  gtinCore,
  gtinVariants,
  mapFdcFood,
  mapFdcNutrients,
  pickFdcFood,
  tidyCase,
} from "../fdcBrandedService";

const realFetch = global.fetch;
const realKey = config.fdc.apiKey;
const mockFetch = jest.fn();
const TEST_KEY = "test-data-gov-key";

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as unknown as Response;
}

const row = (nutrientId: number, unitName: string, value: unknown) => ({ nutrientId, unitName, value });

/** Trimmed from the live answer for 044000032029 on 2026-12-11 (fdcId 2500691). */
const oreo = {
  fdcId: 2500691,
  description: "CHOCOLATE SANDWICH COOKIES, CHOCOLATE",
  dataType: "Branded",
  gtinUpc: "044000032029",
  publishedDate: "2023-03-16",
  brandOwner: "Nabisco Biscuit Company",
  brandName: "OREO",
  foodCategory: "Cookies & Biscuits",
  packageWeight: "14.3 OZ/405 g",
  servingSizeUnit: "GRM",
  servingSize: 34.0,
  ingredients:
    "UNBLEACHED ENRICHED FLOUR (WHEAT FLOUR, NIACIN), SUGAR, PALM OIL, LEAVNING (BAKING SODA AND/OR CALCIUM PHOSPHATE), SALT.",
  foodNutrients: [
    row(1003, "G", 2.94),
    row(1004, "G", 20.6),
    row(1005, "G", 73.5),
    row(1008, "KCAL", 471),
    row(2000, "G", 41.2),
    row(1087, "MG", 29.0),
    row(1089, "MG", 4.12),
    row(1092, "MG", 147),
    row(1093, "MG", 382),
  ],
};

/** Trimmed from the live answer for 00051000273482 on 2026-12-11 (fdcId 2775976): a serving in millilitres. */
const soup = {
  fdcId: 2775976,
  description: "CAMPBELL'S SOUP TOMATO",
  dataType: "Branded",
  gtinUpc: "00051000273482",
  publishedDate: "2026-09-24",
  brandOwner: "CAMPBELL SOUP COMPANY",
  brandName: "CAMPBELL'S",
  foodCategory: "Prepared Soups",
  packageWeight: "10.75 ONZ",
  servingSizeUnit: "MLT",
  servingSize: 120.0,
  ingredients: "INGREDIENTS: TOMATO PUREE (WATER, TOMATO PASTE), WATER, WHEAT FLOUR, SUGAR, POTASSIUM CHLORIDE, SALT.",
  foodNutrients: [
    row(1003, "G", 1.67),
    row(1004, "G", 1.25),
    row(1005, "G", 15.0),
    row(1008, "KCAL", 75.0),
    row(1087, "MG", 8.0),
    row(1092, "MG", 500),
    row(1093, "MG", 100),
  ],
};

beforeEach(() => {
  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
  config.fdc.apiKey = TEST_KEY;
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = realFetch;
  config.fdc.apiKey = realKey;
  jest.restoreAllMocks();
});

describe("barcode spellings", () => {
  test("gtinCore drops leading zeros and anything that is not a digit", () => {
    expect(gtinCore("00051000273482")).toBe("51000273482");
    expect(gtinCore("051000273482")).toBe("51000273482");
    expect(gtinCore(" 0 44000-032029 ")).toBe("44000032029");
    expect(gtinCore("0000")).toBe("");
    expect(gtinCore(51000273482)).toBe("");
    expect(gtinCore(undefined)).toBe("");
  });

  test("gtinVariants: as scanned, then padded to 12, 13 and 14 digits, no repeats", () => {
    expect(gtinVariants("044000032029")).toEqual(["044000032029", "0044000032029", "00044000032029"]);
    // An EAN-13 with no leading zero cannot be a 12-digit code.
    expect(gtinVariants("3017620422003")).toEqual(["3017620422003", "03017620422003"]);
    expect(gtinVariants("0044000032029")).toEqual(["0044000032029", "044000032029", "00044000032029"]);
    expect(gtinVariants("00000000")).toEqual([]);
  });
});

describe("tidyCase", () => {
  test("ALL-CAPS text becomes title case; an apostrophe does not start a word", () => {
    expect(tidyCase("CAMPBELL'S SOUP TOMATO")).toBe("Campbell's Soup Tomato");
    expect(tidyCase("CHOCOLATE SANDWICH COOKIES, CHOCOLATE")).toBe("Chocolate Sandwich Cookies, Chocolate");
    expect(tidyCase("MAC & CHEESE (FAMILY-SIZE)")).toBe("Mac & Cheese (Family-Size)");
  });

  test("mixed case and text without letters are left alone", () => {
    expect(tidyCase("Nabisco Biscuit Company")).toBe("Nabisco Biscuit Company");
    expect(tidyCase("100 %")).toBe("100 %");
  });
});

describe("mapFdcNutrients", () => {
  test("reads the nine nutrients by id, already per 100 g in app units", () => {
    expect(mapFdcNutrients(oreo.foodNutrients)).toEqual({
      kcal: 471,
      protein_g: 2.94,
      carbs_g: 73.5,
      fat_g: 20.6,
      potassium_mg: 147,
      phosphorus_mg: null,
      sodium_mg: 382,
      calcium_mg: 29,
      magnesium_mg: null,
    });
  });

  test("phosphorus and magnesium are read when FDC has them; a zero is a value, not unknown", () => {
    const values = mapFdcNutrients([row(1091, "MG", 120), row(1090, "MG", 0), row(1093, "mg", 5)]);
    expect(values.phosphorus_mg).toBe(120);
    expect(values.magnesium_mg).toBe(0);
    expect(values.sodium_mg).toBe(5);
  });

  test("a row in another unit is never converted: it is unknown", () => {
    const values = mapFdcNutrients([row(1093, "G", 0.4), row(1008, "kJ", 1970), row(1092, "UG", 147000)]);
    expect(values.sodium_mg).toBeNull();
    expect(values.kcal).toBeNull();
    expect(values.potassium_mg).toBeNull();
  });

  test("negative, non-finite, string and missing values are unknown, never 0", () => {
    const values = mapFdcNutrients([
      row(1093, "MG", -1),
      row(1092, "MG", "147"),
      row(1003, "G", Number.NaN),
      row(1004, "G", undefined),
      { nutrientId: 1005, value: 10 },
      { nutrientId: "1008", unitName: "KCAL", value: 100 },
      "junk",
      null,
    ]);
    expect(Object.values(values).every((v) => v === null)).toBe(true);
  });

  test("values over the physical limits are unknown (a provider's unit slip)", () => {
    const values = mapFdcNutrients([row(1093, "MG", 40_000), row(1092, "MG", 147), row(1008, "KCAL", 4710)]);
    expect(values.sodium_mg).toBeNull();
    expect(values.kcal).toBeNull();
    expect(values.potassium_mg).toBe(147);
  });

  test("macros that add up to more than 105 g are all unknown", () => {
    const values = mapFdcNutrients([row(1003, "G", 50), row(1004, "G", 40), row(1005, "G", 30), row(1093, "MG", 10)]);
    expect(values).toMatchObject({ protein_g: null, fat_g: null, carbs_g: null, sodium_mg: 10 });
  });

  test("repeated rows that agree are that value; rows that disagree make the nutrient unknown", () => {
    // Shape of the live record for 00016000275287: as packaged twice, then as prepared.
    const values = mapFdcNutrients([
      row(1092, "MG", 641),
      row(1090, "MG", 700),
      row(1093, "MG", 487),
      row(1092, "MG", 641),
      row(1090, "MG", 154),
      row(1093, "MG", 487),
      row(1092, "MG", 278),
      row(1090, "MG", 37),
      row(1091, "MG", 256),
    ]);
    expect(values.potassium_mg).toBeNull();
    expect(values.magnesium_mg).toBeNull();
    expect(values.sodium_mg).toBe(487);
    expect(values.phosphorus_mg).toBe(256);
    // A disagreement is not undone by a later row, and an unusable row is not a disagreement.
    expect(mapFdcNutrients([row(1093, "MG", 1), row(1093, "MG", 2), row(1093, "MG", 1)]).sodium_mg).toBeNull();
    expect(mapFdcNutrients([row(1093, "MG", 382), row(1093, "G", 0.4), row(1093, "MG", -1)]).sodium_mg).toBe(382);
  });

  test("anything that is not a list is all unknown", () => {
    for (const bad of [undefined, null, "rows", { 1093: 382 }]) {
      expect(Object.values(mapFdcNutrients(bad)).every((v) => v === null)).toBe(true);
    }
  });
});

describe("mapFdcFood", () => {
  test("a gram serving: title-case name and brand, serving, package, category, ingredients", () => {
    expect(mapFdcFood(oreo)).toMatchObject({
      fdcId: 2500691,
      name: "Chocolate Sandwich Cookies, Chocolate",
      brand: "Oreo",
      servingGrams: 34,
      quantityText: "14.3 OZ/405 g",
      category: "Cookies & Biscuits",
      perVolume: false,
    });
    expect(mapFdcFood(oreo).ingredientsText).toContain("CALCIUM PHOSPHATE");
  });

  test("a millilitre serving is not a gram serving; the INGREDIENTS: lead-in is dropped", () => {
    const food = mapFdcFood(soup);
    expect(food.name).toBe("Campbell's Soup Tomato");
    expect(food.brand).toBe("Campbell's");
    expect(food.servingGrams).toBeNull();
    expect(food.perVolume).toBe(true);
    expect(food.ingredientsText).toBe(
      "TOMATO PUREE (WATER, TOMATO PASTE), WATER, WHEAT FLOUR, SUGAR, POTASSIUM CHLORIDE, SALT."
    );
    expect(food.per100g.potassium_mg).toBe(500);
  });

  test("the brand owner stands in for a missing brand; empty and wrong-typed fields are null", () => {
    const food = mapFdcFood({ brandOwner: "CAMPBELL SOUP COMPANY", description: "  ", servingSize: "34", fdcId: "7" });
    expect(food).toMatchObject({
      fdcId: null,
      name: null,
      brand: "Campbell Soup Company",
      servingGrams: null,
      ingredientsText: null,
      quantityText: null,
      category: null,
      perVolume: false,
    });
  });

  test("a zero or unit-less serving is not a serving; long text is cut", () => {
    expect(mapFdcFood({ servingSize: 0, servingSizeUnit: "g" }).servingGrams).toBeNull();
    expect(mapFdcFood({ servingSize: 30 }).servingGrams).toBeNull();
    expect(mapFdcFood({ servingSize: 30, servingSizeUnit: "g" }).servingGrams).toBe(30);
    expect(mapFdcFood({ description: "a".repeat(200) }).name).toHaveLength(80);
  });
});

describe("pickFdcFood", () => {
  test("matches the same GTIN whatever its zero padding", () => {
    expect(pickFdcFood([soup], "051000273482")).toBe(soup);
    expect(pickFdcFood([soup], "0051000273482")).toBe(soup);
    expect(pickFdcFood([oreo], "00044000032029")).toBe(oreo);
  });

  test("another product in the results is never taken", () => {
    expect(pickFdcFood([oreo, soup], "0021000604113")).toBeNull();
    // A code that only shares digits is not the same code.
    expect(pickFdcFood([{ ...oreo, gtinUpc: "0440000320290" }], "044000032029")).toBeNull();
    expect(pickFdcFood([{ ...oreo, gtinUpc: undefined }, "junk", null], "044000032029")).toBeNull();
    expect(pickFdcFood([], "044000032029")).toBeNull();
  });

  test("the newest published record wins; a record of another data type is skipped", () => {
    const old = { ...oreo, fdcId: 1, publishedDate: "2019-04-01" };
    const undated = { ...oreo, fdcId: 2, publishedDate: undefined };
    const survey = { ...oreo, fdcId: 3, publishedDate: "2030-01-01", dataType: "Survey (FNDDS)" };
    expect(pickFdcFood([old, undated, survey, oreo], "044000032029")).toBe(oreo);
  });
});

describe("fdcBrandedService.lookup", () => {
  test("asks for every spelling of the code, Branded only, with the key in a header and not in the URL", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ totalHits: 1, foods: [oreo] }));
    const food = await fdcBrandedService.lookup("044000032029");

    expect(food?.name).toBe("Chocolate Sandwich Cookies, Chocolate");
    expect(food?.per100g.potassium_mg).toBe(147);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.nal.usda.gov/fdc/v1/foods/search" +
        "?query=044000032029%200044000032029%2000044000032029&dataType=Branded&pageSize=10"
    );
    expect(url.includes(TEST_KEY)).toBe(false);
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Api-Key"] === TEST_KEY).toBe(true);
    expect(init.method).toBe("GET");
  });

  test("no hits, or only other products: null", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ totalHits: 0, foods: [] }));
    expect(await fdcBrandedService.lookup("044000032029")).toBeNull();
    mockFetch.mockResolvedValueOnce(jsonResponse({ totalHits: 1, foods: [soup] }));
    expect(await fdcBrandedService.lookup("044000032029")).toBeNull();
  });

  test("no key, a blank key or a code that is not 8–14 digits: null without a request", async () => {
    expect(await fdcBrandedService.lookup("12345")).toBeNull();
    expect(await fdcBrandedService.lookup("04400003202X")).toBeNull();
    config.fdc.apiKey = undefined;
    expect(fdcBrandedService.isConfigured()).toBe(false);
    expect(await fdcBrandedService.lookup("044000032029")).toBeNull();
    config.fdc.apiKey = "   ";
    expect(await fdcBrandedService.lookup("044000032029")).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  async function lookupError(): Promise<FdcLookupError> {
    try {
      await fdcBrandedService.lookup("044000032029", { timeoutMs: 20 });
    } catch (error) {
      return error as FdcLookupError;
    }
    throw new Error("expected lookup to throw");
  }

  test("a bad key (403), the rate limit (429) and a server error are network failures with the status", async () => {
    for (const status of [403, 429, 500]) {
      mockFetch.mockResolvedValueOnce(jsonResponse({ error: { code: "API_KEY_INVALID" } }, status));
      const error = await lookupError();
      expect(error).toBeInstanceOf(FdcLookupError);
      expect(error.kind).toBe("network");
      expect(error.status).toBe(status);
    }
  });

  test("no connection and a timeout are network failures", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect((await lookupError()).kind).toBe("network");

    mockFetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(Object.assign(new Error("Aborted"), { name: "AbortError" }))
          );
        })
    );
    expect((await lookupError()).kind).toBe("network");
  });

  test("a caller's abort cancels the request and is not logged", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const caller = new AbortController();
    mockFetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(Object.assign(new Error("Aborted"), { name: "AbortError" }))
          );
        })
    );
    const pending = fdcBrandedService.lookup("044000032029", { signal: caller.signal });
    caller.abort();
    await expect(pending).rejects.toBeInstanceOf(FdcLookupError);
    expect(warn).not.toHaveBeenCalled();
  });

  test("a body that is not JSON, or has no foods list, is an invalid response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError("Unexpected token <")),
    } as unknown as Response);
    expect((await lookupError()).kind).toBe("invalid_response");
    for (const body of [["not", "an", "object"], {}, { foods: "none" }]) {
      mockFetch.mockResolvedValueOnce(jsonResponse(body));
      expect((await lookupError()).kind).toBe("invalid_response");
    }
  });

  test("a failure is logged with its kind and status only, never the key", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(jsonResponse({}, 403));
    await lookupError();
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls).includes(TEST_KEY)).toBe(false);
  });
});
