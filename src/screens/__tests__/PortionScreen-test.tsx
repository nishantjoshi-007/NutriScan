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
