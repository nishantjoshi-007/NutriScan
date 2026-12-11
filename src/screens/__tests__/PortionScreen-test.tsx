import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import PortionScreen from "../PortionScreen";
import { NUTRIENT_KEYS } from "../../services/db/foodSchema";
import type { Food, Nutrients } from "../../services/foodTableService";
import type { ModelEstimate } from "../../types/analysis";
import type { Per100gSources } from "../../utils/nutrientSources";

const mockGetById = jest.fn();

jest.mock("../../services/foodTableService", () => ({
  __esModule: true,
  default: { getById: (...a: unknown[]) => mockGetById(...a) },
}));
jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => true }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    ReactModule.useEffect(() => cb(), [cb]);
  },
}));

function nutrients(values: Partial<Nutrients>): Nutrients {
  const out = {} as Nutrients;
  for (const k of NUTRIENT_KEYS) out[k] = null;
  return { ...out, ...values };
}

// Per 100 g. 80 g → K 157 / P 126 / Na 238 (all medium); 120 g → K 235 / P 190 / Na 358.
const chapati: Food = {
  id: "fndds:chapati",
  nameEn: "Chapati",
  nameGu: "રોટલી",
  source: "fndds",
  sourceId: "1",
  licence: "CC0",
  category: null,
  dataQuality: "reference",
  per100g: nutrients({ kcal: 300, protein_g: 8, potassium_mg: 196, phosphorus_mg: 158, sodium_mg: 298 }),
  portions: [
    { labelEn: "1 piece", labelGu: "1 નંગ", grams: 40 },
    { labelEn: "2 pieces", labelGu: "2 નંગ", grams: 80 },
    { labelEn: "3 pieces", labelGu: "3 નંગ", grams: 120 },
  ],
};

const label: ModelEstimate = {
  dishName: "American slices",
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
  ingredients: ["Milk, whey, salt, sodium phosphate"],
  portionGrams: 19,
};

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn() } as any;
}
const routeOf = (params: object) => ({ key: "p", name: "Portion", params }) as any;
const tableParams = {
  foodId: "fndds:chapati",
  dishName: "Chapati",
  photoUri: "file:///p.jpg",
  suggestedGrams: 80,
  source: "camera",
};

beforeEach(async () => {
  mockGetById.mockReset().mockResolvedValue(chapati);
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<PortionScreen /> table dish", () => {
  test("preselects the suggested portion and previews K / P / Na with bands and the verdict", async () => {
    const screen = await render(<PortionScreen navigation={makeNavigation()} route={routeOf(tableParams)} />);
    expect(await screen.findByText("How much?")).toBeTruthy();
    expect(mockGetById).toHaveBeenCalledWith("fndds:chapati");
    expect(screen.getByText("Chapati")).toBeTruthy();
    expect(screen.getByText("Verified table")).toBeTruthy();
    expect(screen.getByText("AI guessed about 80 g. Change it below if it looks wrong.")).toBeTruthy();
    expect(screen.getByLabelText("2 pieces, 80 g").props.accessibilityState).toMatchObject({ selected: true });

    expect(screen.getByText("In 80 g")).toBeTruthy();
    expect(screen.getByLabelText("Potassium, 157 mg, Medium")).toBeTruthy();
    expect(screen.getByLabelText("Phosphorus, 126 mg, Medium")).toBeTruthy();
    expect(screen.getByLabelText("Sodium, 238 mg, Medium")).toBeTruthy();
    expect(screen.getByTestId("portion-verdict").props.accessibilityLabel).toMatch(/Caution/);
    // Largest portions from recommendedPortionGrams: low stops at Na 140 mg → 45 g; medium at P 199 mg → 125 g.
    expect(screen.getByText("Stays low in potassium, phosphorus and sodium up to: 45 g")).toBeTruthy();
    expect(screen.getByText("Stays at medium or below up to: 125 g")).toBeTruthy();
  });

  test("choosing another portion updates the preview; Show result passes the grams", async () => {
    const navigation = makeNavigation();
    const screen = await render(<PortionScreen navigation={navigation} route={routeOf(tableParams)} />);
    await fireEvent.press(await screen.findByLabelText("3 pieces, 120 g"));
    expect(screen.getByText("In 120 g")).toBeTruthy();
    expect(screen.getByLabelText("Potassium, 235 mg, Medium")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", {
      source: "camera",
      weight: 120,
      grams: 120,
      foodId: "fndds:chapati",
      modelEstimate: undefined,
      photoUri: "file:///p.jpg",
      foodName: undefined,
    });
  });

  test("typed grams update the preview; an invalid amount shows an error and blocks the result", async () => {
    const screen = await render(<PortionScreen navigation={makeNavigation()} route={routeOf(tableParams)} />);
    const input = await screen.findByLabelText("Enter grams");
    await fireEvent.changeText(input, "50");
    expect(screen.getByText("In 50 g")).toBeTruthy();
    expect(screen.getByText("By weight")).toBeTruthy();

    await fireEvent.changeText(input, "0");
    await fireEvent.press(screen.getByTestId("portion-use"));
    expect(screen.getByText("Enter a number from 1 to 5,000.")).toBeTruthy();
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId("portion-preview")).toBeNull();
  });

  test("without a suggestion nothing is chosen and Show result waits", async () => {
    const screen = await render(
      <PortionScreen navigation={makeNavigation()} route={routeOf({ ...tableParams, suggestedGrams: undefined })} />
    );
    expect(await screen.findByText("Choose an amount")).toBeTruthy();
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByText(/AI guessed/)).toBeNull();
  });

  test("many or long portion names become a list of rows", async () => {
    mockGetById.mockResolvedValue({
      ...chapati,
      portions: [
        { labelEn: "1 cup, mashed", labelGu: null, grams: 225 },
        { labelEn: "1 banana", labelGu: null, grams: 126 },
        { labelEn: "1 slice", labelGu: null, grams: 6 },
        { labelEn: "1 cup", labelGu: null, grams: 150 },
      ],
    });
    const screen = await render(
      <PortionScreen navigation={makeNavigation()} route={routeOf({ ...tableParams, suggestedGrams: 126 })} />
    );
    expect(await screen.findByTestId("portion-row-0")).toBeTruthy();
    expect(screen.queryByTestId("portion-segments")).toBeNull();
    expect(screen.getByLabelText("1 banana, 126 g").props.accessibilityState).toMatchObject({ checked: true });
  });

  test("a missing potassium value is unknown everywhere, never safe", async () => {
    mockGetById.mockResolvedValue({
      ...chapati,
      per100g: nutrients({ protein_g: 1, potassium_mg: null, phosphorus_mg: 10, sodium_mg: 5 }),
    });
    const screen = await render(<PortionScreen navigation={makeNavigation()} route={routeOf(tableParams)} />);
    expect(await screen.findByLabelText("Potassium. Not available")).toBeTruthy();
    expect(screen.getByTestId("portion-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Not available/);
    expect(screen.getByText("Stays low in potassium, phosphorus and sodium up to: Not available")).toBeTruthy();
    expect(screen.queryByText("Safe")).toBeNull();
  });

  test("sizes that fail to load offer Try again and Back", async () => {
    mockGetById.mockRejectedValueOnce(new Error("disk"));
    const navigation = makeNavigation();
    const screen = await render(<PortionScreen navigation={navigation} route={routeOf(tableParams)} />);
    expect(await screen.findByText("The portion sizes for Chapati didn’t load; please try again.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("In 80 g")).toBeTruthy();
    expect(mockGetById).toHaveBeenCalledTimes(2);
  });
});

describe("<PortionScreen /> estimates and labels", () => {
  test("a model reading is flagged as an unverified estimate, with ≈ numbers", async () => {
    const navigation = makeNavigation();
    const screen = await render(
      <PortionScreen
        navigation={navigation}
        route={routeOf({
          foodId: null,
          dishName: "Handvo",
          suggestedGrams: 150,
          modelEstimate: { ...label, dishName: "Handvo", per100g: { ...label.per100g, phosphorus_mg: 60 } },
          source: "camera",
        })}
      />
    );
    expect(await screen.findByText("Handvo")).toBeTruthy();
    expect(mockGetById).not.toHaveBeenCalled();
    expect(screen.getByText("AI estimate, not verified")).toBeTruthy();
    // Reached from the photo's "None of these, use AI estimate": true whether or not the table had candidates.
    expect(
      screen.getByText("These numbers are the AI’s estimate, not from the food table. Treat them as rough.")
    ).toBeTruthy();
    expect(screen.queryByTestId("portion-form")).toBeNull();
    expect(screen.queryByTestId("portion-typed")).toBeNull();
    expect(screen.getByText("AI only")).toBeTruthy();
    expect(screen.getByText("Handvo has no set sizes in the table yet, so enter grams.")).toBeTruthy();
    expect(screen.getByText("In 150 g, about")).toBeTruthy();
    expect(screen.getByText("≈317")).toBeTruthy();
    expect(screen.getByText("150 g · AI guess")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Results",
      expect.objectContaining({ foodId: null, grams: 150, foodName: "Handvo", modelEstimate: expect.any(Object) })
    );
  });

  test("a barcode product reads as package-label data, not an AI estimate", async () => {
    const navigation = makeNavigation();
    const screen = await render(
      <PortionScreen
        navigation={navigation}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          suggestedGrams: 19,
          modelEstimate: label,
          source: "barcode",
          barcode: "0021000604113",
        })}
      />
    );
    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(screen.getAllByText("From the package label").length).toBeGreaterThan(0);
    expect(screen.getByText("One serving on the package label is 19 g.")).toBeTruthy();
    expect(screen.queryByText("AI estimate, not verified")).toBeNull();
    expect(screen.queryByText(/AI guess/)).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.getByTestId("portion-verdict").props.accessibilityLabel).toMatch(/package label/);

    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Results",
      expect.objectContaining({
        source: "barcode",
        foodId: null,
        grams: 19,
        modelEstimate: label,
        barcode: "0021000604113",
      })
    );
  });

  test("a barcode estimate that searched the web (D-062): sources and the chip show and go on to Results", async () => {
    const navigation = makeNavigation();
    const web = { webSources: ["kraftheinz.com"], searchSuggestionHtml: '<div class="chip">kraft singles</div>' };
    const screen = await render(
      <PortionScreen
        navigation={navigation}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          suggestedGrams: 19,
          modelEstimate: label,
          source: "barcode",
          barcode: "0021000604113",
          ...web,
        })}
      />
    );
    expect(await screen.findByText("Sources: kraftheinz.com")).toBeTruthy();
    expect(screen.getByTestId("portion-search-suggestion")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", expect.objectContaining({ source: "barcode", ...web }));
  });

  test("a rough guess (D-062) reads ≈ with 'Rough AI guess' on its card", async () => {
    const guessed: ModelEstimate = {
      ...label,
      per100g: { ...label.per100g, phosphorus_mg: 820 },
      per100gSources: { potassium_mg: "label", phosphorus_mg: "ai_guess", sodium_mg: "label" },
    };
    const screen = await render(
      <PortionScreen
        navigation={makeNavigation()}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          suggestedGrams: 19,
          modelEstimate: guessed,
          source: "barcode",
          barcode: "0021000604113",
        })}
      />
    );
    expect((await screen.findByTestId("portion-phosphorus")).props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, Rough AI guess"
    );
    expect(screen.getByTestId("portion-phosphorus-source").props.children).toBe("Rough AI guess");
    expect(screen.queryByTestId("portion-potassium-source")).toBeNull();
  });

  test("a label with estimated values (D-060): ≈ and the source tag on those cards only, mixed source line", async () => {
    const mixed: ModelEstimate = {
      ...label,
      per100g: { ...label.per100g, phosphorus_mg: 820, magnesium_mg: 20 },
      per100gSources: {
        kcal: "label",
        protein_g: "label",
        carbs_g: "label",
        fat_g: "label",
        potassium_mg: "label",
        phosphorus_mg: "ai_estimate",
        sodium_mg: "label",
        calcium_mg: "label",
        magnesium_mg: "off_estimate",
      },
    };
    const navigation = makeNavigation();
    const screen = await render(
      <PortionScreen
        navigation={navigation}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          suggestedGrams: 19,
          modelEstimate: mixed,
          source: "barcode",
          barcode: "0021000604113",
        })}
      />
    );
    expect(await screen.findByText("From the label · 2 values estimated")).toBeTruthy();
    // 820 × 0.19 = 155.8 → ≈156 mg, medium, with its tag; the label's own values stay plain.
    expect(screen.getByTestId("portion-phosphorus").props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, AI estimate"
    );
    expect(screen.getByTestId("portion-phosphorus-source").props.children).toBe("AI estimate");
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toBe("Potassium, 40 mg, Low");
    expect(screen.queryByTestId("portion-potassium-source")).toBeNull();
    // The card, and the two "stays … up to" lines (worked out from the estimated phosphorus).
    expect(screen.getAllByText(/≈/)).toHaveLength(3);
    // The verdict runs on the mixed set: phosphorus medium sets it.
    expect(screen.getByTestId("portion-verdict").props.accessibilityLabel).toMatch(/label and the estimated values/);

    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", expect.objectContaining({ modelEstimate: mixed }));
  });

  test("label sources with nothing estimated read like a plain label", async () => {
    const exact: ModelEstimate = {
      ...label,
      per100gSources: { potassium_mg: "label", phosphorus_mg: "unknown", sodium_mg: "label", protein_g: "label" },
    };
    const screen = await render(
      <PortionScreen
        navigation={makeNavigation()}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          suggestedGrams: 19,
          modelEstimate: exact,
          source: "barcode",
        })}
      />
    );
    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(screen.queryByText(/values? estimated/)).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.getByTestId("portion-phosphorus").props.accessibilityLabel).toMatch(/Not available/);
  });

  test.each([
    ["no suggestion", undefined],
    ["a suggestion that did not come from the label", 100],
  ])("a label without a serving size never claims one (%s)", async (_case, suggestedGrams) => {
    const screen = await render(
      <PortionScreen
        navigation={makeNavigation()}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          ...(suggestedGrams !== undefined ? { suggestedGrams } : {}),
          modelEstimate: { ...label, portionGrams: null },
          source: "barcode",
        })}
      />
    );
    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(screen.queryByText(/One serving on the package label/)).toBeNull();
    expect(screen.getByTestId("portion-guess")).toHaveTextContent(
      "The package label gives its values per 100 g. Enter how much you have below."
    );
    expect(screen.queryByText(/AI guess/)).toBeNull();
  });
});

describe("<PortionScreen /> typed Ask AI lookup (D-061)", () => {
  // Per 100 g. Dry has about 4.7 times the potassium of cooked: the form is never assumed.
  const dry: ModelEstimate = {
    dishName: "Split mung beans",
    per100g: {
      kcal: 347,
      protein_g: 24,
      carbs_g: 63,
      fat_g: 1.2,
      potassium_mg: 1250,
      phosphorus_mg: 370,
      sodium_mg: 15,
      calcium_mg: 130,
      magnesium_mg: 190,
    },
    state: "dry",
    basis: "web",
    ingredients: ["split mung beans"],
    portionGrams: 50,
  };
  const cooked: ModelEstimate = {
    ...dry,
    per100g: { ...dry.per100g, kcal: 105, protein_g: 7, potassium_mg: 266, phosphorus_mg: 99, sodium_mg: 2 },
    state: "cooked",
    portionGrams: 150,
  };
  const CHIP = '<a class="chip" href="https://www.google.com/search?q=mung">mung beans nutrition</a>';
  const sources = ["fdc.nal.usda.gov", "ifct2017.com"];
  const lookupParams = (aiLookup: object = {}) => ({
    foodId: null,
    dishName: "Split mung beans",
    source: "text",
    aiLookup: {
      query: "mag ni dal",
      estimates: [dry, cooked],
      preselected: null,
      dishNameGu: null,
      basis: "web",
      sources,
      searchSuggestionHtml: CHIP,
      ...aiLookup,
    },
  });
  const renderLookup = (aiLookup: object = {}, navigation = makeNavigation()) =>
    render(<PortionScreen navigation={navigation} route={routeOf(lookupParams(aiLookup))} />);
  const selected = (node: { props: { accessibilityState?: { selected?: boolean } } }) =>
    node.props.accessibilityState?.selected;

  test("two forms and none stated: no number, no verdict and no result until the user picks", async () => {
    const navigation = makeNavigation();
    const screen = await renderLookup({}, navigation);
    expect(await screen.findByText("How much?")).toBeTruthy();
    expect(mockGetById).not.toHaveBeenCalled();
    expect(screen.getByText("Which form are you weighing?")).toBeTruthy();
    // Neither form is preselected, and the reason to choose is spelled out.
    expect(selected(screen.getByTestId("portion-form-0"))).toBe(false);
    expect(selected(screen.getByTestId("portion-form-1"))).toBe(false);
    expect(screen.getByLabelText("Dry, uncooked")).toBeTruthy();
    expect(screen.getByLabelText("Cooked")).toBeTruthy();
    expect(screen.getByTestId("portion-choose-form")).toHaveTextContent(
      "Choose the form first. 100 g of a dry food has roughly three times as much potassium, phosphorus and sodium as 100 g of the same food cooked."
    );
    expect(screen.queryByTestId("portion-preview")).toBeNull();
    expect(screen.queryByTestId("portion-verdict")).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.queryByText(/AI guessed/)).toBeNull();
    // No amount is prefilled from either form.
    expect(screen.getByTestId("portion-grams").props.value).toBe("");
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: true });

    // An amount alone is not enough: still no numbers, and Show result does nothing.
    await fireEvent.changeText(screen.getByTestId("portion-grams"), "100");
    expect(screen.queryByTestId("portion-preview")).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.getByTestId("portion-choose-form")).toBeTruthy();
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  test("picking a form shows its numbers as estimates; the prefilled grams follow the form until the user sets an amount", async () => {
    const screen = await renderLookup();
    await fireEvent.press(await screen.findByTestId("portion-form-0"));
    expect(selected(screen.getByTestId("portion-form-0"))).toBe(true);
    expect(screen.queryByTestId("portion-choose-form")).toBeNull();
    // Dry, the lookup's 50 g portion: K 1250 × 0.5 = 625, P 185, Na 7.5 → 8.
    expect(screen.getByTestId("portion-grams").props.value).toBe("50");
    expect(screen.getByText("AI guessed about 50 g. Change it below if it looks wrong.")).toBeTruthy();
    expect(screen.getByText("In 50 g, about")).toBeTruthy();
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 625 mg, /);
    expect(screen.getByTestId("portion-phosphorus").props.accessibilityLabel).toMatch(/^Phosphorus, about 185 mg, /);
    expect(screen.getByText("≈625")).toBeTruthy();
    expect(screen.getByTestId("portion-verdict")).toBeTruthy();
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: false });

    // Cooked, no amount set yet: the prefilled grams become the cooked portion (150 g): K 266 × 1.5 = 399.
    await fireEvent.press(screen.getByTestId("portion-form-1"));
    expect(screen.getByTestId("portion-grams").props.value).toBe("150");
    expect(screen.getByText("In 150 g, about")).toBeTruthy();
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 399 mg, /);
  });

  test("switching the form recalculates the numbers for the same typed grams, and keeps the amount", async () => {
    const navigation = makeNavigation();
    const screen = await renderLookup({}, navigation);
    await fireEvent.changeText(await screen.findByTestId("portion-grams"), "100");
    await fireEvent.press(screen.getByTestId("portion-form-0"));
    expect(screen.getByText("In 100 g, about")).toBeTruthy();
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 1,250 mg, /);
    expect(screen.getByTestId("portion-phosphorus").props.accessibilityLabel).toMatch(/^Phosphorus, about 370 mg, /);
    expect(screen.getByTestId("portion-sodium").props.accessibilityLabel).toMatch(/^Sodium, about 15 mg, /);
    const dryVerdict = screen.getByTestId("portion-verdict").props.accessibilityLabel;

    await fireEvent.press(screen.getByTestId("portion-form-1"));
    expect(screen.getByTestId("portion-grams").props.value).toBe("100");
    expect(screen.getByText("In 100 g, about")).toBeTruthy();
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 266 mg, /);
    expect(screen.getByTestId("portion-phosphorus").props.accessibilityLabel).toMatch(/^Phosphorus, about 99 mg, /);
    expect(screen.getByTestId("portion-sodium").props.accessibilityLabel).toMatch(/^Sodium, about 2 mg, /);
    expect(screen.getByTestId("portion-verdict").props.accessibilityLabel).not.toBe(dryVerdict);

    // Changing the weight still recalculates from the chosen form's per-100 g values: 266 × 2 = 532.
    await fireEvent.changeText(screen.getByTestId("portion-grams"), "200");
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 532 mg, /);

    // Show result carries the chosen form's estimate, the name, and the fresh answer's sources and chip.
    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", {
      source: "text",
      weight: 200,
      grams: 200,
      foodId: null,
      modelEstimate: cooked,
      photoUri: undefined,
      foodName: "Split mung beans",
      foodNameGu: null,
      webSources: sources,
      searchSuggestionHtml: CHIP,
    });
  });

  test("a form stated in the typed text is preselected, with numbers at once", async () => {
    const screen = await renderLookup({ preselected: 1 });
    expect(await screen.findByText("In 150 g, about")).toBeTruthy();
    expect(selected(screen.getByTestId("portion-form-1"))).toBe(true);
    expect(selected(screen.getByTestId("portion-form-0"))).toBe(false);
    expect(screen.queryByTestId("portion-choose-form")).toBeNull();
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 399 mg, /);
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: false });
  });

  test("a lone dry or cooked estimate the text did not name is offered, never assumed: nothing until the user selects it", async () => {
    const navigation = makeNavigation();
    const screen = await renderLookup({ estimates: [cooked], preselected: null }, navigation);
    expect(await screen.findByText("Which form are you weighing?")).toBeTruthy();
    expect(selected(screen.getByTestId("portion-form-0"))).toBe(false);
    expect(screen.getByTestId("portion-choose-form")).toHaveTextContent(
      "Only numbers for this form were found. Select it only if it is what you are weighing: 100 g of a dry food has roughly three times as much potassium, phosphorus and sodium as 100 g of the same food cooked."
    );
    // No amount, number or verdict from the cooked values, even with grams typed.
    expect(screen.getByTestId("portion-grams").props.value).toBe("");
    await fireEvent.changeText(screen.getByTestId("portion-grams"), "100");
    expect(screen.queryByTestId("portion-preview")).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.queryByTestId("portion-form-line")).toBeNull();
    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("portion-form-0"));
    expect(screen.queryByTestId("portion-choose-form")).toBeNull();
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 266 mg, /);
    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Results",
      expect.objectContaining({ grams: 100, modelEstimate: cooked })
    );
  });

  test("a single estimate the text named has no switch; a line says which form it is", async () => {
    const navigation = makeNavigation();
    const screen = await renderLookup({ estimates: [dry], preselected: 0 }, navigation);
    expect(await screen.findByText("In 50 g, about")).toBeTruthy();
    expect(screen.queryByTestId("portion-form")).toBeNull();
    expect(screen.queryByText("Which form are you weighing?")).toBeNull();
    expect(screen.queryByTestId("portion-choose-form")).toBeNull();
    expect(screen.getByTestId("portion-form-line")).toHaveTextContent("Numbers are for the dry, uncooked food");
    await fireEvent.press(screen.getByTestId("portion-show"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Results",
      expect.objectContaining({ grams: 50, modelEstimate: dry, foodName: "Split mung beans" })
    );
  });

  test("a single as-eaten estimate has no switch and says so; without a portion guess nothing is prefilled", async () => {
    const banana: ModelEstimate = { ...cooked, dishName: "Banana", state: "as_eaten", portionGrams: null };
    const screen = await renderLookup({ estimates: [banana], preselected: 0 });
    expect(await screen.findByText("Choose an amount")).toBeTruthy();
    expect(screen.queryByTestId("portion-form")).toBeNull();
    expect(screen.getByTestId("portion-form-line")).toHaveTextContent("Numbers are for the food as eaten");
    expect(screen.queryByTestId("portion-preview")).toBeNull();
    expect(screen.getByTestId("portion-show").props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(screen.getByTestId("portion-grams"), "100");
    expect(screen.getByTestId("portion-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 266 mg, /);
  });

  test("a web answer: what was typed, the web estimate line, the sources by title and Google's chip", async () => {
    const screen = await renderLookup();
    expect(await screen.findByText("Split mung beans")).toBeTruthy();
    expect(screen.getByTestId("portion-typed")).toHaveTextContent("You typed “mag ni dal”");
    expect(screen.getByText("AI estimate from web sources, not verified")).toBeTruthy();
    expect(
      screen.getByText("The AI found these numbers by searching the web. They are rough and have not been checked.")
    ).toBeTruthy();
    expect(screen.getByTestId("portion-web-sources")).toHaveTextContent("Sources: fdc.nal.usda.gov, ifct2017.com");
    // Titles only: no address is shown.
    expect(screen.queryByText(/https:/)).toBeNull();
    expect(screen.getByTestId("portion-search-suggestion-web").props.source.html).toContain(CHIP);
    expect(screen.getByText("AI only")).toBeTruthy();
    expect(screen.queryByText(/no set sizes in the table/)).toBeNull();
  });

  test("a web answer without a chip or sources shows neither", async () => {
    const screen = await renderLookup({ searchSuggestionHtml: undefined, sources: [] });
    expect(await screen.findByText("AI estimate from web sources, not verified")).toBeTruthy();
    expect(screen.queryByTestId("portion-search-suggestion")).toBeNull();
    expect(screen.queryByTestId("portion-web-sources")).toBeNull();
  });

  test("an answer from the model's memory says the web search did not answer; no sources, no chip", async () => {
    const fromMemory = (e: ModelEstimate): ModelEstimate => ({ ...e, basis: "memory" });
    const screen = await renderLookup({
      estimates: [fromMemory(dry), fromMemory(cooked)],
      basis: "memory",
      sources: [],
      searchSuggestionHtml: undefined,
    });
    expect(await screen.findByText("AI estimate, not verified")).toBeTruthy();
    expect(
      screen.getByText("The web search didn’t answer, so these numbers are the AI’s own estimate. Treat them as rough.")
    ).toBeTruthy();
    expect(screen.queryByText("AI estimate from web sources, not verified")).toBeNull();
    expect(screen.queryByTestId("portion-web-sources")).toBeNull();
    expect(screen.queryByTestId("portion-search-suggestion")).toBeNull();
    await screen.unmount();

    // Google's chip goes with any answer the search call produced, even one no web page backs.
    const withChip = await renderLookup({
      estimates: [fromMemory(dry), fromMemory(cooked)],
      basis: "memory",
      sources: [],
    });
    expect(await withChip.findByText("AI estimate, not verified")).toBeTruthy();
    expect(withChip.getByTestId("portion-search-suggestion")).toBeTruthy();
    expect(withChip.queryByTestId("portion-web-sources")).toBeNull();
  });

  test("an answer from memory still has its form picked before any number", async () => {
    const fromMemory = (e: ModelEstimate): ModelEstimate => ({ ...e, basis: "memory" });
    const screen = await renderLookup({
      estimates: [fromMemory(dry), fromMemory(cooked)],
      basis: "memory",
      sources: [],
      searchSuggestionHtml: undefined,
    });
    await screen.findByText("AI estimate, not verified");
    // The form still has to be picked.
    expect(screen.getByTestId("portion-choose-form")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("portion-form-1"));
    expect(screen.getByText("≈399")).toBeTruthy();
  });

  test("a missing value in the chosen form stays unknown, never a number from the other form", async () => {
    const cookedNoK: ModelEstimate = { ...cooked, per100g: { ...cooked.per100g, potassium_mg: null } };
    const screen = await renderLookup({ estimates: [dry, cookedNoK], preselected: 1 });
    expect(await screen.findByLabelText("Potassium. Not available")).toBeTruthy();
    expect(screen.getByTestId("portion-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Not available/);
    expect(screen.queryByText("Safe")).toBeNull();
  });

  test("Gujarati: the lookup's Gujarati name and translated form labels", async () => {
    await i18n.changeLanguage("gu");
    const screen = await renderLookup({ dishNameGu: "મગની દાળ" });
    expect(await screen.findByText("મગની દાળ")).toBeTruthy();
    expect(screen.queryByText("Split mung beans")).toBeNull();
    expect(screen.getByText("તમે કયા સ્વરૂપનું વજન કરો છો?")).toBeTruthy();
    expect(screen.getByLabelText("સૂકું, કાચું")).toBeTruthy();
    expect(screen.getByLabelText("રાંધેલું")).toBeTruthy();
    expect(screen.getByTestId("portion-typed")).toHaveTextContent("તમે લખ્યું “mag ni dal”");
  });

  test("without a Gujarati name the English one shows in Gujarati too", async () => {
    await i18n.changeLanguage("gu");
    const screen = await renderLookup({ dishNameGu: null });
    expect(await screen.findByText("Split mung beans")).toBeTruthy();
  });
});

describe("<PortionScreen /> Gujarati", () => {
  test("Gujarati name, portion labels and actions", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<PortionScreen navigation={makeNavigation()} route={routeOf(tableParams)} />);
    expect(await screen.findByText("કેટલું?")).toBeTruthy();
    expect(screen.getByText("રોટલી")).toBeTruthy();
    // The segment and the footer summary both name the chosen portion.
    expect(screen.getAllByText("2 નંગ")).toHaveLength(2);
    expect(screen.getByText("પરિણામ જુઓ")).toBeTruthy();
  });
});

describe("<PortionScreen /> estimated inputs on derived lines and additive notes", () => {
  const sources = (over: Per100gSources): Per100gSources => ({
    kcal: "label",
    protein_g: "label",
    carbs_g: "label",
    fat_g: "label",
    potassium_mg: "label",
    phosphorus_mg: "label",
    sodium_mg: "label",
    calcium_mg: "label",
    magnesium_mg: "label",
    ...over,
  });
  const product = (over: Partial<ModelEstimate>): ModelEstimate => ({
    ...label,
    per100g: { ...label.per100g, phosphorus_mg: 820, magnesium_mg: 20 },
    ...over,
  });
  const renderLabel = (modelEstimate: ModelEstimate) =>
    render(
      <PortionScreen
        navigation={makeNavigation()}
        route={routeOf({
          foodId: null,
          dishName: "American slices",
          suggestedGrams: 19,
          modelEstimate,
          source: "barcode",
          barcode: "0021000604113",
        })}
      />
    );

  test("the stays-low / medium lines read ≈ (spoken 'about') when K, P or Na is estimated", async () => {
    const screen = await renderLabel(product({ per100gSources: sources({ phosphorus_mg: "off_estimate" }) }));
    const low = await screen.findByTestId("portion-stay-low");
    expect(low).toHaveTextContent("Stays low in potassium, phosphorus and sodium up to: ≈10 g");
    expect(low.props.accessibilityLabel).toBe("Stays low in potassium, phosphorus and sodium up to: about 10 g");
    expect(screen.getByTestId("portion-stay-medium")).toHaveTextContent("Stays at medium or below up to: ≈20 g");
  });

  test("an estimate that is not an input of the lines (calcium) leaves them exact", async () => {
    const screen = await renderLabel(product({ per100gSources: sources({ calcium_mg: "ai_estimate" }) }));
    const low = await screen.findByTestId("portion-stay-low");
    expect(low).toHaveTextContent("Stays low in potassium, phosphorus and sodium up to: 10 g");
    expect(low.props.accessibilityLabel).toBe("Stays low in potassium, phosphorus and sodium up to: 10 g");
    expect(screen.getByTestId("portion-stay-medium")).toHaveTextContent("Stays at medium or below up to: 20 g");
  });

  test("estimated phosphorus with listed phosphate additives shows both notes, as on Results", async () => {
    const screen = await renderLabel(product({ per100gSources: sources({ phosphorus_mg: "ai_estimate" }) }));
    expect(await screen.findByTestId("portion-additive-present")).toBeTruthy();
    expect(screen.getByText("Contains phosphate additive")).toBeTruthy();
    expect(
      screen.getByText("Phosphorus may be higher: this estimate may not include the phosphate additives on the label.")
    ).toBeTruthy();
    expect(screen.getByTestId("portion-phosphorus-higher")).toBeTruthy();
  });

  test("no note when phosphorus is printed", async () => {
    const screen = await renderLabel(product({ per100gSources: sources({ magnesium_mg: "ai_estimate" }) }));
    expect(await screen.findByTestId("portion-preview")).toBeTruthy();
    expect(screen.queryByTestId("portion-additive-present")).toBeNull();
    expect(screen.queryByTestId("portion-phosphorus-higher")).toBeNull();
  });

  test("no note when no phosphate additive is listed", async () => {
    const screen = await renderLabel(
      product({ ingredients: ["Milk, salt, enzymes"], per100gSources: sources({ phosphorus_mg: "ai_estimate" }) })
    );
    expect(await screen.findByTestId("portion-preview")).toBeTruthy();
    expect(screen.queryByTestId("portion-additive-present")).toBeNull();
    expect(screen.queryByTestId("portion-phosphorus-higher")).toBeNull();
  });
});
