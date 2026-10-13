import { readFileSync } from "node:fs";
import path from "node:path";
import { NUTRIENT_KEYS, type Nutrients } from "../../../src/services/db/foodSchema";
import { recipePer100g, roundSig } from "../household";
import { VITAMIN_D_IU_PER_MCG, vitaminAIu, vitaminDIu } from "../units";

const per100 = (values: Partial<Nutrients>): Nutrients =>
  ({ ...Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])), ...values }) as Nutrients;

// FNDDS per-100 g values of the example's ingredients (data/household-recipes.yaml).
const LENTILS = per100({ potassium_mg: 367, phosphorus_mg: 179, sodium_mg: 233 });
const WATER = per100({ potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 4 });
const GHEE = per100({ potassium_mg: 5, phosphorus_mg: 3, sodium_mg: 2 });

describe("recipePer100g", () => {
  test("the worked example in household-recipes.yaml", () => {
    const out = recipePer100g(
      [
        { per100g: LENTILS, grams: 300 },
        { per100g: WATER, grams: 150 },
        { per100g: GHEE, grams: 5 },
      ],
      430
    );
    expect(out.potassium_mg).toBe(256.1);
    expect(out.phosphorus_mg).toBe(124.9);
    expect(out.sodium_mg).toBe(164);
  });

  test("the YAML example uses the ingredients and weights tested here", () => {
    // Text check: jest-expo resolves the `yaml` package to its browser ESM build, which Jest cannot load.
    const text = readFileSync(path.join(__dirname, "../../../data/household-recipes.yaml"), "utf8");
    const example = text.slice(text.indexOf("- key: example-masoor-dal"));
    expect(example).toMatch(/draft: true/);
    expect(example).toMatch(/food_id: fndds:2707425\s+grams: 300\s/);
    expect(example).toMatch(/food_id: fndds:2710707\s+grams: 150\s/);
    expect(example).toMatch(/food_id: fndds:2710168\s+grams: 5\s/);
    expect(example).toMatch(/cooked_weight_g: 430\s/);
  });

  test("without a cooked weight the dish weighs what went in", () => {
    const out = recipePer100g([
      { per100g: LENTILS, grams: 100 },
      { per100g: WATER, grams: 100 },
    ]);
    expect(out.potassium_mg).toBe(183.5);
  });

  test("an unknown ingredient value makes the dish's value unknown, not lower", () => {
    const out = recipePer100g([
      { per100g: LENTILS, grams: 100 },
      { per100g: { ...GHEE, potassium_mg: null }, grams: 5 },
    ]);
    expect(out.potassium_mg).toBeNull();
    expect(out.sodium_mg).not.toBeNull();
  });

  test.each([
    [[], 100],
    [[{ per100g: LENTILS, grams: 0 }], 100],
    [[{ per100g: LENTILS, grams: 10 }], 0],
  ])("rejects bad input %#", (ingredients, weight) => {
    expect(() => recipePer100g(ingredients, weight)).toThrow();
  });
});

describe("unit conversions", () => {
  test("vitamin D: 1 µg = 40 IU", () => {
    expect(VITAMIN_D_IU_PER_MCG).toBe(40);
    expect(vitaminDIu(2.5)).toBe(100);
    expect(vitaminDIu(null)).toBeNull();
  });

  test("vitamin A IU from retinol and provitamin A carotenoids (USDA SR definition)", () => {
    // Banana, FNDDS 2709224: retinol 0, beta-carotene 8, alpha-carotene 7, beta-cryptoxanthin 0 µg.
    expect(vitaminAIu({ retinol: 0, betaCarotene: 8, alphaCarotene: 7, cryptoxanthin: 0 })).toBe(19.17);
    // Pure retinol: 0.3 µg = 1 IU.
    expect(vitaminAIu({ retinol: 3, betaCarotene: 0, alphaCarotene: 0, cryptoxanthin: 0 })).toBe(10);
    expect(vitaminAIu({ retinol: 3, betaCarotene: null, alphaCarotene: 0, cryptoxanthin: 0 })).toBeNull();
  });

  test("roundSig keeps four significant figures", () => {
    expect(roundSig(69.31620025634766)).toBe(69.32);
    expect(roundSig(0.0035629451740533113)).toBe(0.003563);
    expect(roundSig(0)).toBe(0);
  });
});
