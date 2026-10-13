import en from "../../i18n/locales/en.json";
import gu from "../../i18n/locales/gu.json";
import { CKD_DAILY_LIMITS, DAILY_LIMIT_UNITS, SERVING_BANDS } from "../../constants/ckdLimits";
import { ICON_PATHS } from "../../components/ui/icons/paths";
import {
  ADDITIVE_PRESENTATION,
  BAND_PRESENTATION,
  DAY_FIT_PRESENTATION,
  type DayAmounts,
  fitsUsualDay,
  isUsableAmount,
  NOT_AVAILABLE_LABEL_KEY,
  nutrientBand,
  phosphateAdditiveFlag,
  pral,
  PRAL_LABEL_KEYS,
  recommendedPortionGrams,
  scaleNutrients,
  servingVerdict,
  shareOfDailyLimit,
  toTone,
} from "../verdict";

/**
 * Reference foods, per 100 g, USDA SR Legacy (FoodData Central):
 *   Cheddar cheese (NDB 01009): protein 24.90 g, P 512 mg, K 98 mg, Mg 28 mg, Ca 721 mg.
 *   Banana, raw (NDB 09040):   protein 1.09 g,  P 22 mg,  K 358 mg, Mg 27 mg, Ca 5 mg, Na 1 mg.
 * Remer & Manz 1995 list cheddar at about +19 and banana at about −5.5 from older food tables; with
 * the SR Legacy inputs above the formula gives +19.15 and −6.77. The sign is what the app shows.
 */
const CHEDDAR = { protein_g: 24.9, phosphorus_mg: 512, potassium_mg: 98, magnesium_mg: 28, calcium_mg: 721 };
const BANANA = { protein_g: 1.09, phosphorus_mg: 22, potassium_mg: 358, magnesium_mg: 27, calcium_mg: 5 };

describe("nutrientBand: AKF / FDA per-serving edges", () => {
  test.each([
    ["potassium", 0, "low"],
    ["potassium", 150, "low"],
    ["potassium", 150.5, "medium"],
    ["potassium", 151, "medium"],
    ["potassium", 250, "medium"],
    ["potassium", 250.5, "high"],
    ["potassium", 251, "high"],
    ["phosphorus", 100, "low"],
    ["phosphorus", 101, "medium"],
    ["phosphorus", 199, "medium"],
    ["phosphorus", 200, "high"],
    ["sodium", 140, "low"],
    ["sodium", 141, "medium"],
    ["sodium", 459, "medium"],
    ["sodium", 460, "high"],
  ] as const)("%s %p mg is %s", (nutrient, mg, band) => {
    expect(nutrientBand(nutrient, mg)).toBe(band);
  });

  test.each([null, undefined, Number.NaN, -1, -0.01, Number.POSITIVE_INFINITY])("%p is unknown, never low", (mg) => {
    for (const n of ["potassium", "phosphorus", "sodium"] as const) expect(nutrientBand(n, mg)).toBe("unknown");
  });

  test("bands come from SERVING_BANDS", () => {
    expect(SERVING_BANDS.potassium).toEqual({ lowMax: 150, highMin: 251 });
    expect(SERVING_BANDS.phosphorus).toEqual({ lowMax: 100, highMin: 200 });
    expect(SERVING_BANDS.sodium).toEqual({ lowMax: 140, highMin: 460 });
    expect(Object.isFrozen(SERVING_BANDS)).toBe(true);
    expect(Object.isFrozen(SERVING_BANDS.potassium)).toBe(true);
  });
});

describe("isUsableAmount: anything but a finite non-negative number is unknown", () => {
  test("accepts zero and positive finite numbers", () => {
    expect(isUsableAmount(0)).toBe(true);
    expect(isUsableAmount(12.5)).toBe(true);
  });

  test("rejects missing, negative, non-finite and non-numeric values", () => {
    for (const value of [undefined, null, -1, Number.NaN, Number.POSITIVE_INFINITY, "120", {}]) {
      expect(isUsableAmount(value)).toBe(false);
    }
  });
});

describe("toTone and presentation", () => {
  test("bands map onto the existing tones", () => {
    expect(toTone("low")).toBe("success");
    expect(toTone("medium")).toBe("warning");
    expect(toTone("high")).toBe("danger");
    expect(toTone("unknown")).toBe("neutral");
  });

  test("every status carries an icon and a label, not colour alone", () => {
    for (const table of [BAND_PRESENTATION, DAY_FIT_PRESENTATION, ADDITIVE_PRESENTATION]) {
      for (const p of Object.values(table)) {
        expect(ICON_PATHS[p.icon]).toBeDefined();
        expect(p.labelKey).toMatch(/^verdict\./);
      }
    }
  });

  test("absent additive and unknown states are never shown as success", () => {
    expect(ADDITIVE_PRESENTATION.absent.tone).not.toBe("success");
    expect(ADDITIVE_PRESENTATION.unknown.tone).toBe("neutral");
    expect(DAY_FIT_PRESENTATION.unknown.tone).toBe("neutral");
  });

  test("every label key exists in both locales", () => {
    const lookup = (dict: unknown, key: string) =>
      key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dict);
    const keys = [
      NOT_AVAILABLE_LABEL_KEY,
      "verdict.day.overBy",
      ...Object.values(PRAL_LABEL_KEYS),
      ...[BAND_PRESENTATION, DAY_FIT_PRESENTATION, ADDITIVE_PRESENTATION].flatMap((t) =>
        Object.values(t).map((p) => p.labelKey)
      ),
    ];
    for (const key of keys) {
      expect(typeof lookup(en, key)).toBe("string");
      expect(typeof lookup(gu, key)).toBe("string");
    }
  });
});

describe("servingVerdict: worst band wins, any unknown makes the whole verdict unknown", () => {
  test("all low", () => {
    expect(servingVerdict({ potassium_mg: 100, phosphorus_mg: 50, sodium_mg: 10 })).toEqual({
      overall: "low",
      drivers: ["potassium", "phosphorus", "sodium"],
      bands: { potassium: "low", phosphorus: "low", sodium: "low" },
    });
  });

  test("worst band and its drivers", () => {
    const v = servingVerdict({ potassium_mg: 200, phosphorus_mg: 250, sodium_mg: 500 });
    expect(v.overall).toBe("high");
    expect(v.drivers).toEqual(["phosphorus", "sodium"]);
    expect(servingVerdict({ potassium_mg: 200, phosphorus_mg: 50, sodium_mg: 10 }).drivers).toEqual(["potassium"]);
  });

  test("null potassium makes the verdict unknown even when P and Na are low", () => {
    const v = servingVerdict({ potassium_mg: null, phosphorus_mg: 20, sodium_mg: 5 });
    expect(v.overall).toBe("unknown");
    expect(v.drivers).toEqual(["potassium"]);
    expect(v.overall).not.toBe("low");
  });

  test.each([undefined, Number.NaN, -5])("potassium %p is unknown too", (k) => {
    expect(servingVerdict({ potassium_mg: k, phosphorus_mg: 20, sodium_mg: 5 }).overall).toBe("unknown");
  });

  test("a known high wins over an unknown: a missing value can never lower it", () => {
    const v = servingVerdict({ potassium_mg: undefined, phosphorus_mg: 20, sodium_mg: 1200 });
    expect(v.overall).toBe("high");
    expect(v.drivers).toEqual(["sodium"]);
    expect(v.bands.potassium).toBe("unknown");
  });

  test("a known medium does not win over an unknown: the verdict stays unknown", () => {
    const v = servingVerdict({ potassium_mg: undefined, phosphorus_mg: 150, sodium_mg: 5 });
    expect(v.overall).toBe("unknown");
    expect(v.drivers).toEqual(["potassium"]);
    expect(v.bands.phosphorus).toBe("medium");
  });

  test("regression: a high-K food the model labels low / safe comes out high", () => {
    // The literature failure (docs/research/ai-model.md §2): the model calls a high-potassium food safe.
    // A medium banana (118 g) has ~422 mg K. Only the numbers count; the model's enums are ignored.
    const modelOutput = {
      minerals: { potassium: 358 * 1.18, phosphorus: 22 * 1.18, sodium: 1 * 1.18 },
      renalDiet: { overallSafetyFlag: "safe", potassiumLevel: "low" },
    };
    const v = servingVerdict({
      potassium_mg: modelOutput.minerals.potassium,
      phosphorus_mg: modelOutput.minerals.phosphorus,
      sodium_mg: modelOutput.minerals.sodium,
    });
    expect(v.overall).toBe("high");
    expect(v.drivers).toEqual(["potassium"]);
    expect(toTone(v.overall)).toBe("danger");
  });

  test("regression: a food with null potassium is unknown, not safe", () => {
    const v = servingVerdict({ potassium_mg: null, phosphorus_mg: null, sodium_mg: null });
    expect(v.overall).toBe("unknown");
    expect(v.drivers).toEqual(["potassium", "phosphorus", "sodium"]);
    expect(toTone(v.overall)).toBe("neutral");
  });
});

describe("shareOfDailyLimit", () => {
  test("fractions of the household limits, including protein and calories, not clamped", () => {
    expect(shareOfDailyLimit("potassium", 1000)).toBe(0.5);
    expect(shareOfDailyLimit("phosphorus", 200)).toBe(0.25);
    expect(shareOfDailyLimit("sodium", 2000)).toBe(1);
    expect(shareOfDailyLimit("protein", 20)).toBe(0.5);
    expect(shareOfDailyLimit("calories", 3000)).toBe(1.5);
    expect(shareOfDailyLimit("potassium", 0)).toBe(0);
  });

  test.each([null, undefined, Number.NaN, -1])("%p is null", (amount) => {
    expect(shareOfDailyLimit("potassium", amount)).toBeNull();
  });

  test("an unusable limit is null, not a division by zero", () => {
    expect(shareOfDailyLimit("protein", 10, { ...CKD_DAILY_LIMITS, protein: 0 })).toBeNull();
    expect(shareOfDailyLimit("protein", 10, { ...CKD_DAILY_LIMITS, protein: Number.NaN })).toBeNull();
  });

  test("household limits and units", () => {
    expect(CKD_DAILY_LIMITS).toEqual({ calories: 2000, potassium: 2000, phosphorus: 800, sodium: 2000, protein: 40 });
    expect(DAILY_LIMIT_UNITS).toEqual({
      calories: "kcal",
      potassium: "mg",
      phosphorus: "mg",
      sodium: "mg",
      protein: "g",
    });
  });
});

describe("pral", () => {
  test("cheddar is acid-forming (≈ +19 mEq)", () => {
    const r = pral(CHEDDAR);
    expect(r).not.toBeNull();
    expect(r!.value).toBeCloseTo(19.15, 2);
    expect(r!.sign).toBe("acid");
    expect(r!.partial).toBe(false);
  });

  test("banana is alkaline-forming (≈ −6.8 mEq)", () => {
    const r = pral(BANANA);
    expect(r!.value).toBeCloseTo(-6.77, 2);
    expect(r!.sign).toBe("alkaline");
    expect(r!.partial).toBe(false);
  });

  test("missing magnesium or calcium counts as 0 and is reported as partial", () => {
    const r = pral({ protein_g: 1.09, phosphorus_mg: 22, potassium_mg: 358 });
    expect(r!.value).toBeCloseTo(-6.0, 2);
    expect(r!.sign).toBe("alkaline");
    expect(r!.partial).toBe(true);
    expect(pral({ ...BANANA, calcium_mg: Number.NaN })!.partial).toBe(true);
    expect(pral({ ...BANANA, magnesium_mg: -3 })!.partial).toBe(true);
  });

  test("protein, phosphorus or potassium missing gives null", () => {
    expect(pral({ ...BANANA, protein_g: null })).toBeNull();
    expect(pral({ ...BANANA, phosphorus_mg: undefined })).toBeNull();
    expect(pral({ ...BANANA, potassium_mg: Number.NaN })).toBeNull();
    expect(pral({ ...BANANA, potassium_mg: -1 })).toBeNull();
  });

  test("near zero is neutral", () => {
    expect(pral({ protein_g: 0, phosphorus_mg: 0, potassium_mg: 0, magnesium_mg: 0, calcium_mg: 0 })!.sign).toBe(
      "neutral"
    );
    // 0.0366·1 = +0.0366 rounds to 0.0 at one decimal
    expect(pral({ protein_g: 0, phosphorus_mg: 1, potassium_mg: 0, magnesium_mg: 0, calcium_mg: 0 })!.sign).toBe(
      "neutral"
    );
    expect(pral({ protein_g: 0, phosphorus_mg: 2, potassium_mg: 0, magnesium_mg: 0, calcium_mg: 0 })!.sign).toBe(
      "acid"
    );
  });
});

describe("banding at display precision", () => {
  test("rounds to whole mg before comparing", () => {
    expect(nutrientBand("potassium", 250.96)).toBe("high");
    expect(nutrientBand("potassium", 250.4)).toBe("medium");
    expect(nutrientBand("phosphorus", 199.96)).toBe("high");
    expect(nutrientBand("sodium", 459.97)).toBe("high");
  });

  test("K 501 mg/100 g, target medium: 50 g shows 251 mg (high), so 45 g", () => {
    expect(
      recommendedPortionGrams({
        perHundredGrams: { potassium_mg: 501, phosphorus_mg: 0, sodium_mg: 0 },
        targetBand: "medium",
      })
    ).toBe(45);
  });
});

describe("phosphate additive codes in lists", () => {
  test.each([
    "Raising agents (500(ii), 450(i))",
    "Stabilizer (452(i))",
    "INS No. 450",
    "INS:451",
    "Emulsifier (541)",
    "Thickener (1410)",
    "modified starch (1412, 1413)",
    "starch, 1414",
    "Starch (1442)",
    "Acidity regulator (338)",
  ])("%p is present", (text) => {
    expect(phosphateAdditiveFlag(text)).toBe("present");
  });

  test.each(["E330", "E300", "E3390", "500(ii)", "Raising agent (500(ii))", "citric acid (330)"])(
    "%p is absent",
    (text) => {
      expect(phosphateAdditiveFlag(text)).toBe("absent");
    }
  );
});

describe("phosphateAdditiveFlag", () => {
  test.each([
    "Sodium Phosphate",
    "carbonated water, sugar, phosphoric acid, natural flavours",
    "wheat flour, disodium pyrophosphate, baking soda",
    "chicken, water, sodium tripolyphosphate",
    "PHOSPHATE",
  ])("%p is present", (text) => {
    expect(phosphateAdditiveFlag(text)).toBe("present");
  });

  test("an array of ingredients", () => {
    expect(phosphateAdditiveFlag(["water", "sugar", "calcium phosphate"])).toBe("present");
    expect(phosphateAdditiveFlag(["water", "sugar", "salt"])).toBe("absent");
  });

  test.each(["E339", "acidity regulator (E 450)", "INS 451(i)", "e-341", "INS452"])("code %p is present", (text) => {
    expect(phosphateAdditiveFlag(text)).toBe("present");
  });

  test("other E numbers are not phosphates", () => {
    expect(phosphateAdditiveFlag("citric acid (E330), E300, E3390")).toBe("absent");
  });

  test("the bare word phosphorus also flags (documented: /phos/i, conservative)", () => {
    expect(phosphateAdditiveFlag("phosphorus")).toBe("present");
  });

  test.each<[string, string[] | string | null | undefined]>([
    ["null", null],
    ["undefined", undefined],
    ["empty string", ""],
    ["blank string", "   "],
    ["empty array", []],
    ["array of blanks", ["", "  "]],
    ["separators only", " ; , "],
  ])("no list (%s) is unknown, not absent", (_label, list) => {
    expect(phosphateAdditiveFlag(list)).toBe("unknown");
  });
});

describe("scaleNutrients", () => {
  test("linear and null-preserving", () => {
    expect(
      scaleNutrients({ potassium_mg: 358, phosphorus_mg: null, sodium_mg: Number.NaN, protein_g: -1 }, 50)
    ).toEqual({
      potassium_mg: 179,
      phosphorus_mg: null,
      sodium_mg: null,
      protein_g: null,
    });
    expect(scaleNutrients({ potassium_mg: 358 }, 0)).toEqual({ potassium_mg: 0 });
  });

  test.each([null, undefined, Number.NaN, -10])("unusable grams %p make every value null", (grams) => {
    expect(scaleNutrients({ potassium_mg: 358, sodium_mg: 1 }, grams)).toEqual({ potassium_mg: null, sodium_mg: null });
  });
});

describe("recommendedPortionGrams", () => {
  const banana = { potassium_mg: 358, phosphorus_mg: 22, sodium_mg: 1 };

  test("banana: high in K, low in P → 40 g for the low band, 70 g for medium", () => {
    expect(recommendedPortionGrams({ perHundredGrams: banana, targetBand: "low" })).toBe(40);
    // 70 g = 250.6 mg K shows as 251 mg, which is high; 65 g = 232.7 mg
    expect(recommendedPortionGrams({ perHundredGrams: banana, targetBand: "medium" })).toBe(65);
  });

  test("the most restrictive nutrient decides", () => {
    // Na 400 mg/100 g bounds the low band at 35 g; K would allow 150 g
    expect(
      recommendedPortionGrams({
        perHundredGrams: { potassium_mg: 100, phosphorus_mg: 10, sodium_mg: 400 },
        targetBand: "low",
      })
    ).toBe(35);
  });

  test("an exact edge on the grid is inside low, but outside medium", () => {
    // 50 g of 300 mg/100 g is exactly 150 mg: low
    expect(
      recommendedPortionGrams({
        perHundredGrams: { potassium_mg: 300, phosphorus_mg: 0, sodium_mg: 0 },
        targetBand: "low",
      })
    ).toBe(50);
    // 50 g of 502 mg/100 g is exactly 251 mg: high, so medium stops at 45 g
    expect(
      recommendedPortionGrams({
        perHundredGrams: { potassium_mg: 502, phosphorus_mg: 0, sodium_mg: 0 },
        targetBand: "medium",
      })
    ).toBe(45);
  });

  test("null when even 5 g is over the band", () => {
    // table salt, ~38758 mg Na / 100 g
    expect(
      recommendedPortionGrams({
        perHundredGrams: { potassium_mg: 8, phosphorus_mg: 0, sodium_mg: 38758 },
        targetBand: "low",
      })
    ).toBeNull();
  });

  test.each([null, undefined, Number.NaN, -1])("null when a per-100 g value is %p", (k) => {
    expect(
      recommendedPortionGrams({ perHundredGrams: { ...banana, potassium_mg: k }, targetBand: "medium" })
    ).toBeNull();
  });

  test("Infinity when none of K, P, Na bounds the portion", () => {
    expect(
      recommendedPortionGrams({
        perHundredGrams: { potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0 },
        targetBand: "low",
      })
    ).toBe(Infinity);
  });
});

describe("fitsUsualDay", () => {
  const usual: DayAmounts = { calories: 1500, potassium_mg: 1600, phosphorus_mg: 600, sodium_mg: 1500, protein_g: 30 };
  // A medium banana, 118 g
  const portion: DayAmounts = { calories: 105, potassium_mg: 422, phosphorus_mg: 26, sodium_mg: 1, protein_g: 1.3 };

  test("over and within against the household limits", () => {
    const fit = fitsUsualDay({ usual, portion });
    expect(fit.potassium).toEqual({
      usual: 1600,
      portion: 422,
      limit: 2000,
      total: 2022,
      overBy: 22,
      left: null,
      status: "over",
    });
    expect(fit.phosphorus).toMatchObject({ total: 626, status: "within", overBy: null, left: 174 });
    expect(fit.sodium.status).toBe("within");
    expect(fit.calories).toMatchObject({ total: 1605, limit: 2000, status: "within" });
    expect(fit.protein.status).toBe("within");
    expect(fit.protein.limit).toBe(40);
    expect(fit.protein.left).toBeCloseTo(8.7, 6);
  });

  test("the usual day alone over the limit is over even with no portion value", () => {
    const fit = fitsUsualDay({ usual: { ...usual, potassium_mg: 2500 }, portion: { ...portion, potassium_mg: null } });
    expect(fit.potassium).toMatchObject({ total: null, status: "over", overBy: 500, left: null });
  });

  test("near-zero overage is compared at display precision", () => {
    const within = fitsUsualDay({
      usual: { ...usual, potassium_mg: 1800 },
      portion: { ...portion, potassium_mg: 200.04 },
    });
    expect(within.potassium.status).toBe("within");
    const over = fitsUsualDay({
      usual: { ...usual, potassium_mg: 1800 },
      portion: { ...portion, potassium_mg: 200.6 },
    });
    expect(over.potassium).toMatchObject({ status: "over", overBy: 1 });
    expect(Number.isInteger(over.potassium.overBy)).toBe(true);
  });

  test("protein is compared to one decimal, so a real 0.4 g overage is not hidden", () => {
    const fit = fitsUsualDay({ usual: { ...usual, protein_g: 34 }, portion: { ...portion, protein_g: 6.4 } });
    expect(fit.protein).toMatchObject({ status: "over", overBy: 0.4 });
  });

  test("exactly at the limit is within with nothing left", () => {
    const fit = fitsUsualDay({ usual: { ...usual, potassium_mg: 1800 }, portion: { ...portion, potassium_mg: 200 } });
    expect(fit.potassium).toMatchObject({ total: 2000, status: "within", left: 0, overBy: null });
  });

  test("protein over 40 g", () => {
    const fit = fitsUsualDay({ usual: { ...usual, protein_g: 35 }, portion: { ...portion, protein_g: 8 } });
    expect(fit.protein).toMatchObject({ total: 43, status: "over", overBy: 3 });
  });

  test("unknown propagates per nutrient only", () => {
    const fit = fitsUsualDay({
      usual: { ...usual, protein_g: null },
      portion: { ...portion, sodium_mg: Number.NaN, potassium_mg: -1 },
    });
    expect(fit.protein).toMatchObject({ usual: null, total: null, status: "unknown", overBy: null, left: null });
    expect(fit.sodium).toMatchObject({ portion: null, status: "unknown" });
    expect(fit.potassium).toMatchObject({ portion: null, status: "unknown" });
    expect(fit.phosphorus.status).toBe("within");
    expect(fit.calories.status).toBe("within");
  });

  test("a portion that alone exceeds the limit is over even when the usual day is unknown", () => {
    const fit = fitsUsualDay({
      usual: { ...usual, sodium_mg: null },
      portion: { ...portion, sodium_mg: 2300 },
    });
    expect(fit.sodium).toMatchObject({ usual: null, total: null, status: "over", overBy: 300, left: null });
  });

  test("custom limits are honoured; an unusable limit is unknown", () => {
    const fit = fitsUsualDay({ usual, portion }, { ...CKD_DAILY_LIMITS, sodium: 1000, calories: 0 });
    expect(fit.sodium).toMatchObject({ status: "over", overBy: 501 });
    expect(fit.calories.status).toBe("unknown");
  });
});
