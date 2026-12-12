import React from "react";
import { Linking } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import BarcodeScreen, { BARCODE_TYPES, phosphateAdditiveNames } from "../BarcodeScreen";
import { BarcodeLookupError, type BarcodeProduct } from "../../services/barcodeService";
import type { LabelEstimateInput } from "../../services/labelEstimateService";
import { amountsOf, type SourcedPer100g } from "../../utils/nutrientSources";

let mockOnline = true;
const mockCamera: {
  permission: { granted: boolean; canAskAgain: boolean; status: string } | null;
  props: Record<string, any>;
} = { permission: null, props: {} };
const mockLookup = jest.fn();
const mockFillGaps = jest.fn();

/** `refocus()` re-runs every focus effect, as when the screen comes back into view. */
const mockFocus = {
  listeners: new Set<() => void>(),
  refocus() {
    mockFocus.listeners.forEach((listener) => listener());
  },
};
jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    const [tick, setTick] = ReactModule.useState(0);
    ReactModule.useEffect(() => {
      const listener = () => setTick((n: number) => n + 1);
      mockFocus.listeners.add(listener);
      return () => {
        mockFocus.listeners.delete(listener);
      };
    }, []);
    ReactModule.useEffect(() => cb(), [cb, tick]);
  },
}));

jest.mock("expo-camera", () => {
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  function CameraView(props: Record<string, any>) {
    mockCamera.props = props;
    ReactModule.useEffect(() => {
      props.onCameraReady?.();
    }, []);
    return ReactModule.createElement(View, { testID: "camera-view" });
  }
  return {
    __esModule: true,
    CameraView,
    useCameraPermissions: () => [mockCamera.permission, jest.fn(() => Promise.resolve()), jest.fn()],
  };
});

jest.mock("../../services/barcodeService", () => {
  const actual = jest.requireActual("../../services/barcodeService");
  return { ...actual, __esModule: true, default: { lookup: (...args: unknown[]) => mockLookup(...args) } };
});

jest.mock("../../services/labelEstimateService", () => {
  const actual = jest.requireActual("../../services/labelEstimateService");
  return { ...actual, __esModule: true, default: { fillGaps: (...args: unknown[]) => mockFillGaps(...args) } };
});

jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
}));

jest.mock("../../network/NetworkProvider", () => ({
  useIsOnline: () => mockOnline,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const route = { key: "b", name: "Barcode", params: undefined } as any;

const cheeseValues: SourcedPer100g = {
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

/** A product with these values (amounts derived, as barcodeService does). */
function product(values: SourcedPer100g, over: Partial<BarcodeProduct> = {}): BarcodeProduct {
  return { ...cheese, per100g: values, per100gAmounts: amountsOf(values), ...over };
}

const cheese: BarcodeProduct = {
  code: "0021000604113",
  name: "American slices",
  brand: "Kraft Singles",
  per100g: cheeseValues,
  per100gAmounts: amountsOf(cheeseValues),
  servingGrams: 19,
  ingredientsText: "Milk, whey, salt, emulsifier: sodium phosphate, lactic acid",
  quantityText: null,
  category: null,
  additiveCodes: [],
  source: "openfoodfacts",
  dataSources: ["openfoodfacts"],
};

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn() } as any;
}

async function scan(code: string) {
  await act(async () => mockCamera.props.onBarcodeScanned?.({ type: "ean13", data: code }));
}

beforeEach(async () => {
  mockOnline = true;
  mockCamera.permission = { granted: true, canAskAgain: true, status: "granted" };
  mockCamera.props = {};
  mockLookup.mockReset();
  // Default: the AI layer answers nothing usable, so gaps stay unknown (tests that need an estimate set one).
  mockFillGaps.mockReset().mockImplementation(async (input: LabelEstimateInput) => ({
    per100g: input.per100g,
    status: "failed",
    requestedKeys: [],
    sources: [],
    searchSuggestionHtml: null,
  }));
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<BarcodeScreen /> scanning", () => {
  test("scans retail barcode formats with a labelled window, torch and a way to type instead", async () => {
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);

    expect(mockCamera.props.barcodeScannerSettings).toEqual({
      barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128"],
    });
    expect(BARCODE_TYPES).toHaveLength(5);
    expect(typeof mockCamera.props.onBarcodeScanned).toBe("function");
    expect(screen.getByText("Hold the barcode in the window")).toBeTruthy();
    expect(screen.getByLabelText("Scan window")).toBeTruthy();
    expect(screen.getByTestId("barcode-torch").props.accessibilityLabel).toBe("Torch");

    await fireEvent.press(screen.getByTestId("barcode-torch"));
    expect(mockCamera.props.enableTorch).toBe(true);

    await fireEvent.press(screen.getByText("Type the name instead"));
    expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { query: "" });
  });

  test("one code is looked up once, however often the scanner reports it", async () => {
    mockLookup.mockReturnValue(new Promise(() => {}));
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    const onScanned = mockCamera.props.onBarcodeScanned;

    await act(async () => {
      onScanned({ type: "ean13", data: "0021000604113" });
      onScanned({ type: "ean13", data: "0021000604113" });
      onScanned({ type: "ean13", data: "5000159484695" });
    });

    expect(mockLookup).toHaveBeenCalledTimes(1);
    expect(mockLookup).toHaveBeenCalledWith("0021000604113", { symbology: "ean13" });
    // Looking up: a skeleton and the code, with a way back.
    expect(screen.getByText("Looking up barcode 0021000604113")).toBeTruthy();
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });
});

describe("<BarcodeScreen /> found", () => {
  test("shows the label numbers per serving with bands, the label source and the additive flag", async () => {
    mockLookup.mockResolvedValueOnce(cheese);
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(screen.getByText("Kraft Singles · 1 serving · 19 g")).toBeTruthy();
    expect(await screen.findByText("From the package label")).toBeTruthy();
    expect(screen.getByText("In 1 serving (19 g)")).toBeTruthy();

    // 211 mg/100 g × 19 g = 40.1 → 40 mg (low); 1210 × 0.19 = 229.9 → 230 mg (medium): whole mg, as banded.
    expect(screen.getByTestId("barcode-potassium").props.accessibilityLabel).toBe("Potassium, 40 mg, Low");
    expect(screen.getByTestId("barcode-sodium").props.accessibilityLabel).toBe("Sodium, 230 mg, Medium");
    expect(screen.getByTestId("barcode-protein").props.accessibilityLabel).toBe("Protein, 3 g");
    // Missing phosphorus: "Not available" with the reason, never 0 and never "Low".
    expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe(
      "Phosphorus. Not available. US labels rarely list phosphorus"
    );

    expect(screen.getByText("Contains phosphate additives: sodium phosphate")).toBeTruthy();
    expect(screen.getByText(/Open Database License/)).toBeTruthy();
  });

  test("Use this goes to Portion with the label numbers and the serving size", async () => {
    mockLookup.mockResolvedValueOnce(cheese);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    await fireEvent.press(await screen.findByText("Use this"));

    expect(navigation.navigate).toHaveBeenCalledWith("Portion", {
      foodId: null,
      dishName: "American slices",
      suggestedGrams: 19,
      modelEstimate: {
        dishName: "American slices",
        per100g: cheese.per100gAmounts,
        per100gSources: {
          kcal: "label",
          protein_g: "label",
          carbs_g: "label",
          fat_g: "label",
          potassium_mg: "label",
          phosphorus_mg: "unknown",
          sodium_mg: "label",
          calcium_mg: "label",
          magnesium_mg: "unknown",
        },
        ingredients: [cheese.ingredientsText],
        portionGrams: 19,
      },
      source: "barcode",
      barcode: cheese.code,
    });
  });

  test("values are shown at display precision: 150.4 mg reads 150 mg, 3.04 g reads 3 g", async () => {
    mockLookup.mockResolvedValueOnce(
      product(
        {
          ...cheeseValues,
          potassium_mg: { amount: 150.4, source: "label" },
          sodium_mg: { amount: 140.6, source: "label" },
          protein_g: { amount: 3.04, source: "label" },
        },
        { servingGrams: null }
      )
    );
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("In 100 g")).toBeTruthy();
    expect(screen.getByTestId("barcode-potassium").props.accessibilityLabel).toBe("Potassium, 150 mg, Low");
    expect(screen.getByText("150")).toBeTruthy();
    expect(screen.queryByText(/150\.4/)).toBeNull();
    // 140.6 shows as 141, and is banded as 141 (medium), never as the unrounded value.
    expect(screen.getByTestId("barcode-sodium").props.accessibilityLabel).toBe("Sodium, 141 mg, Medium");
    expect(screen.getByTestId("barcode-protein").props.accessibilityLabel).toBe("Protein, 3 g");
  });

  test("without a serving size it shows 100 g and suggests no serving; no ingredients → additive unknown", async () => {
    mockLookup.mockResolvedValueOnce({ ...cheese, name: null, servingGrams: null, ingredientsText: null });
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("In 100 g")).toBeTruthy();
    expect(screen.getByText("Unnamed product")).toBeTruthy();
    expect(screen.getByTestId("barcode-additive-unknown")).toBeTruthy();
    expect(screen.getByText("Ingredients not available")).toBeTruthy();

    await fireEvent.press(screen.getByText("Use this"));
    const [, params] = navigation.navigate.mock.calls[0];
    expect(params).toMatchObject({ dishName: "Unnamed product" });
    // A per-100 g label is not a 100 g serving: nothing is suggested.
    expect(params).not.toHaveProperty("suggestedGrams");
    expect(params.modelEstimate).toMatchObject({ ingredients: [], portionGrams: null });
  });

  test("Scan again goes back to the scanner and allows a new lookup", async () => {
    mockLookup.mockResolvedValue(cheese);
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");
    await fireEvent.press(await screen.findByText("Scan again"));

    expect(screen.getByTestId("camera-view")).toBeTruthy();
    await scan("0021000604113");
    expect(mockLookup).toHaveBeenCalledTimes(2);
  });
});

describe("<BarcodeScreen /> data sources (USDA FoodData Central)", () => {
  test("an Open Food Facts product credits Open Food Facts only", async () => {
    mockLookup.mockResolvedValueOnce(cheese);
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByTestId("barcode-attribution-off")).toBeTruthy();
    expect(screen.queryByTestId("barcode-attribution-usda")).toBeNull();
  });

  test("a product USDA filled in credits both databases", async () => {
    mockLookup.mockResolvedValueOnce(product(cheeseValues, { dataSources: ["openfoodfacts", "usda"] }));
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByTestId("barcode-attribution-off")).toBeTruthy();
    expect(screen.getByText("Label data from USDA FoodData Central (Branded Foods), public domain.")).toBeTruthy();
  });

  test("a value USDA worked out from the % Daily Value is shown as an estimate with its own tag", async () => {
    mockLookup.mockResolvedValueOnce(
      product(
        { ...cheeseValues, phosphorus_mg: { amount: 620, source: "label_dv" } },
        { dataSources: ["openfoodfacts", "usda"] }
      )
    );
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    // 620 mg/100 g × 19 g = 117.8 → 118 mg, with "about" and the tag; the printed values stay exact.
    expect((await screen.findByTestId("barcode-phosphorus")).props.accessibilityLabel).toBe(
      "Phosphorus, about 118 mg, Medium, From the label’s % Daily Value"
    );
    expect(screen.getByTestId("barcode-potassium").props.accessibilityLabel).toBe("Potassium, 40 mg, Low");
    expect(screen.getByText("From the label · 1 value estimated")).toBeTruthy();
  });

  test("a USDA-only product shows its label values as exact and credits USDA only", async () => {
    mockLookup.mockResolvedValueOnce(
      product(cheeseValues, { name: "Chocolate Sandwich Cookies", source: "usda", dataSources: ["usda"] })
    );
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("Chocolate Sandwich Cookies")).toBeTruthy();
    expect(screen.getByText("From the package label")).toBeTruthy();
    expect(screen.getByTestId("barcode-potassium").props.accessibilityLabel).toBe("Potassium, 40 mg, Low");
    expect(screen.getByTestId("barcode-attribution-usda")).toBeTruthy();
    expect(screen.queryByTestId("barcode-attribution-off")).toBeNull();

    await fireEvent.press(screen.getByTestId("barcode-use"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Portion",
      expect.objectContaining({ source: "barcode", barcode: "0021000604113", dishName: "Chocolate Sandwich Cookies" })
    );
  });
});

describe("<BarcodeScreen /> gaps estimated (D-060)", () => {
  const allLabel: SourcedPer100g = {
    ...cheeseValues,
    phosphorus_mg: { amount: 420, source: "label" },
    magnesium_mg: { amount: 25, source: "label" },
  };

  test("every value on the label: plain cards, 'From the package label', no AI call", async () => {
    mockLookup.mockResolvedValueOnce(product(allLabel));
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("From the package label")).toBeTruthy();
    expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe("Phosphorus, 80 mg, Low");
    expect(screen.queryByTestId("barcode-phosphorus-source")).toBeNull();
    expect(screen.queryByTestId("barcode-estimating")).toBeNull();
    expect(mockFillGaps).not.toHaveBeenCalled();
  });

  test("OFF's estimate fills a gap: ≈ with 'Estimated from ingredients'; no AI call when only minor values are left", async () => {
    mockLookup.mockResolvedValueOnce(
      product({ ...cheeseValues, phosphorus_mg: { amount: 500, source: "off_estimate" } })
    );
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    // 500 mg/100 g × 19 g = 95 mg.
    const p = await screen.findByTestId("barcode-phosphorus");
    expect(p.props.accessibilityLabel).toBe("Phosphorus, about 95 mg, Low, Estimated from ingredients");
    expect(screen.getByText("≈95")).toBeTruthy();
    expect(screen.getByTestId("barcode-phosphorus-source").props.children).toBe("Estimated from ingredients");
    // Label values stay plain.
    expect(screen.getByTestId("barcode-potassium").props.accessibilityLabel).toBe("Potassium, 40 mg, Low");
    expect(screen.getByText("From the label · 1 value estimated")).toBeTruthy();
    // Only magnesium is still missing: not worth a call.
    expect(mockFillGaps).not.toHaveBeenCalled();
    // Phosphate additive + estimated phosphorus: the "may be higher" note.
    expect(screen.getByTestId("barcode-phosphorus-higher")).toBeTruthy();
    expect(
      screen.getByText("Phosphorus may be higher: this estimate may not include the phosphate additives on the label.")
    ).toBeTruthy();
  });

  test("online with a headline gap: skeleton on that card while the AI estimates, then ≈ with 'AI estimate'", async () => {
    let answer: (value: unknown) => void = () => {};
    mockFillGaps.mockImplementationOnce(
      (input: LabelEstimateInput) =>
        new Promise((resolve) => {
          answer = () =>
            resolve({
              per100g: {
                ...input.per100g,
                phosphorus_mg: { amount: 820, source: "ai_estimate" },
                magnesium_mg: { amount: 20, source: "ai_estimate" },
              },
              status: "estimated",
              requestedKeys: ["phosphorus_mg", "magnesium_mg"],
              sources: [],
              searchSuggestionHtml: null,
            });
        })
    );
    mockLookup.mockResolvedValueOnce(cheese);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("Estimating missing values…")).toBeTruthy();
    expect(screen.getByTestId("barcode-phosphorus-estimating")).toBeTruthy();
    expect(screen.queryByTestId("barcode-phosphorus")).toBeNull();
    // The known values show at once.
    expect(screen.getByTestId("barcode-potassium").props.accessibilityLabel).toBe("Potassium, 40 mg, Low");
    expect(mockFillGaps).toHaveBeenCalledTimes(1);
    expect(mockFillGaps.mock.calls[0][0]).toEqual({
      productName: "American slices",
      brand: "Kraft Singles",
      ingredientsText: cheese.ingredientsText,
      code: cheese.code,
      category: null,
      quantityText: null,
      additiveCodes: [],
      per100g: cheeseValues,
    });

    await act(async () => answer(undefined));

    // 820 × 0.19 = 155.8 → 156 mg (medium).
    expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, AI estimate"
    );
    expect(screen.getByTestId("barcode-phosphorus-source").props.children).toBe("AI estimate");
    expect(screen.queryByText("Estimating missing values…")).toBeNull();
    // Phosphorus and magnesium estimated.
    expect(screen.getByText("From the label · 2 values estimated")).toBeTruthy();
    expect(screen.getByTestId("barcode-phosphorus-higher")).toBeTruthy();

    await fireEvent.press(screen.getByText("Use this"));
    const [, params] = navigation.navigate.mock.calls[0];
    expect(params.modelEstimate.per100g).toMatchObject({ phosphorus_mg: 820, magnesium_mg: 20, potassium_mg: 211 });
    expect(params.modelEstimate.per100gSources).toMatchObject({
      phosphorus_mg: "ai_estimate",
      magnesium_mg: "ai_estimate",
      potassium_mg: "label",
    });
  });

  test("web-backed estimate (D-062): sources and Google's chip under the source line, carried to Portion", async () => {
    mockFillGaps.mockImplementationOnce(async (input: LabelEstimateInput) => ({
      per100g: { ...input.per100g, phosphorus_mg: { amount: 820, source: "ai_estimate" } },
      status: "estimated",
      requestedKeys: ["phosphorus_mg", "magnesium_mg"],
      sources: ["kraftheinz.com"],
      searchSuggestionHtml: '<div class="chip">kraft singles</div>',
    }));
    mockLookup.mockResolvedValueOnce(
      product(cheeseValues, { category: "Processed cheeses", quantityText: "340 g", additiveCodes: ["E339"] })
    );
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(await screen.findByText("Sources: kraftheinz.com")).toBeTruthy();
    expect(screen.getByTestId("barcode-search-suggestion")).toBeTruthy();
    expect(screen.getByTestId("barcode-details").props.children).toBe("Processed cheeses · 340 g");
    expect(mockFillGaps.mock.calls[0][0]).toMatchObject({
      category: "Processed cheeses",
      quantityText: "340 g",
      additiveCodes: ["E339"],
    });

    await fireEvent.press(screen.getByText("Use this"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Portion",
      expect.objectContaining({
        webSources: ["kraftheinz.com"],
        searchSuggestionHtml: '<div class="chip">kraft singles</div>',
        // The additive codes travel with the ingredient list, so Results can flag phosphate too.
        modelEstimate: expect.objectContaining({ ingredients: [cheese.ingredientsText, "E339"] }),
      })
    );
  });

  test("no ingredient list (D-062): the estimate still runs and reads 'Rough AI guess'; codes alone raise the flag", async () => {
    mockFillGaps.mockImplementationOnce(async (input: LabelEstimateInput) => ({
      per100g: { ...input.per100g, phosphorus_mg: { amount: 820, source: "ai_guess" } },
      status: "estimated",
      requestedKeys: ["phosphorus_mg", "magnesium_mg"],
      sources: [],
      searchSuggestionHtml: null,
    }));
    mockLookup.mockResolvedValueOnce(product(cheeseValues, { ingredientsText: null, additiveCodes: ["E339"] }));
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(mockFillGaps).toHaveBeenCalledTimes(1);
    expect((await screen.findByTestId("barcode-phosphorus")).props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, Rough AI guess"
    );
    expect(screen.getByTestId("barcode-phosphorus-source").props.children).toBe("Rough AI guess");
    expect(screen.queryByTestId("barcode-web-sources")).toBeNull();
    expect(screen.queryByTestId("barcode-search-suggestion")).toBeNull();
    expect(screen.queryByTestId("barcode-details")).toBeNull();
    // The phosphate code alone raises the flag.
    expect(screen.getByTestId("barcode-additive-present")).toBeTruthy();
    expect(screen.queryByTestId("barcode-additive-unknown")).toBeNull();

    await fireEvent.press(screen.getByText("Use this"));
    const params = navigation.navigate.mock.calls[0][1];
    expect(params.modelEstimate.per100gSources.phosphorus_mg).toBe("ai_guess");
    expect(params.modelEstimate.ingredients).toEqual(["E339"]);
    expect(params).not.toHaveProperty("webSources");
  });

  test("no ingredient list and no phosphate code (E330 only): the additive flag stays unknown, never 'none listed'", async () => {
    mockLookup.mockResolvedValueOnce(product(cheeseValues, { ingredientsText: null, additiveCodes: ["E330"] }));
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");
    expect(await screen.findByTestId("barcode-additive-unknown")).toBeTruthy();
    expect(screen.queryByTestId("barcode-additive-absent")).toBeNull();
    expect(screen.queryByTestId("barcode-additive-present")).toBeNull();
    await fireEvent.press(await screen.findByText("Use this"));
    expect(navigation.navigate.mock.calls[0][1].modelEstimate.ingredients).toEqual([]);
  });

  test("a product with only a name still gets the estimate (the gate reads the same input as the call)", async () => {
    mockLookup.mockResolvedValueOnce(product(cheeseValues, { brand: null, ingredientsText: null }));
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");
    await screen.findByTestId("barcode-found");
    await waitFor(() => expect(mockFillGaps).toHaveBeenCalledTimes(1));
    expect(mockFillGaps.mock.calls[0][0]).toMatchObject({ productName: "American slices", brand: null });
  });

  test("no phosphate additive: an estimated phosphorus has no 'may be higher' note", async () => {
    mockLookup.mockResolvedValueOnce(
      product(
        { ...cheeseValues, phosphorus_mg: { amount: 500, source: "off_estimate" } },
        { ingredientsText: "Milk, salt, cultures" }
      )
    );
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");
    expect(await screen.findByTestId("barcode-additive-absent")).toBeTruthy();
    expect(screen.queryByTestId("barcode-phosphorus-higher")).toBeNull();
  });

  test("the AI estimate fails: the gap stays 'Not available' with the label wording, never an error", async () => {
    mockLookup.mockResolvedValueOnce(cheese);
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");

    await waitFor(() =>
      expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe(
        "Phosphorus. Not available. US labels rarely list phosphorus"
      )
    );
    expect(mockFillGaps).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("barcode-error")).toBeNull();
    expect(screen.queryByText("Estimating missing values…")).toBeNull();
    expect(screen.getByText("From the package label")).toBeTruthy();
    expect(screen.queryByTestId("barcode-phosphorus-higher")).toBeNull();
  });

  test("offline when the result shows: no AI call, gaps stay 'Not available'", async () => {
    let found: (value: BarcodeProduct) => void = () => {};
    mockLookup.mockReturnValueOnce(new Promise<BarcodeProduct>((resolve) => (found = resolve)));
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");
    mockOnline = false;
    await act(async () => found(cheese));

    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(mockFillGaps).not.toHaveBeenCalled();
    expect(screen.queryByText("Estimating missing values…")).toBeNull();
    expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe(
      "Phosphorus. Not available. US labels rarely list phosphorus"
    );
  });

  test("Gujarati: estimate tag and mixed source line", async () => {
    await i18n.changeLanguage("gu");
    mockLookup.mockResolvedValueOnce(
      product({ ...cheeseValues, phosphorus_mg: { amount: 500, source: "off_estimate" } })
    );
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");
    expect(await screen.findByText("લેબલ પરથી · 1 આંકડો અંદાજે")).toBeTruthy();
    expect(screen.getByTestId("barcode-phosphorus-source").props.children).toBe("સામગ્રી પરથી અંદાજ");
    await act(() => i18n.changeLanguage("en"));
  });
});

describe("<BarcodeScreen /> one estimate per product, Use this waits", () => {
  /** fillGaps that answers only when the test says so, with phosphorus estimated. */
  function pendingEstimate() {
    const control = { answer: () => {} };
    mockFillGaps.mockImplementationOnce(
      (input: LabelEstimateInput) =>
        new Promise((resolve) => {
          control.answer = () =>
            resolve({
              per100g: { ...input.per100g, phosphorus_mg: { amount: 820, source: "ai_estimate" } },
              status: "estimated",
              requestedKeys: ["phosphorus_mg", "magnesium_mg"],
              sources: [],
              searchSuggestionHtml: null,
            });
        })
    );
    return control;
  }

  test("an offline → online flap neither starts a second estimate nor drops the running one", async () => {
    const estimate = pendingEstimate();
    mockLookup.mockResolvedValueOnce(cheese);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");
    expect(await screen.findByTestId("barcode-estimating")).toBeTruthy();
    expect(mockFillGaps).toHaveBeenCalledTimes(1);

    mockOnline = false;
    await screen.rerender(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByTestId("offline-banner")).toBeTruthy();
    // Still waiting on the call already made.
    expect(screen.getByTestId("barcode-estimating")).toBeTruthy();
    mockOnline = true;
    await screen.rerender(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    expect(screen.queryByTestId("offline-banner")).toBeNull();
    expect(mockFillGaps).toHaveBeenCalledTimes(1);

    await act(async () => estimate.answer());
    expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, AI estimate"
    );
    expect(mockFillGaps).toHaveBeenCalledTimes(1);
  });

  test("Use this is off (busy, 'Estimating missing values…') while estimating; on once the answer is in", async () => {
    const estimate = pendingEstimate();
    mockLookup.mockResolvedValueOnce(cheese);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    const use = await screen.findByTestId("barcode-use");
    expect(use.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(use.props.accessibilityLabel).toBe("Use this, Estimating missing values…");
    await fireEvent.press(use);
    expect(navigation.navigate).not.toHaveBeenCalled();

    await act(async () => estimate.answer());
    const ready = screen.getByTestId("barcode-use");
    expect(ready.props.accessibilityState).toMatchObject({ disabled: false, busy: false });
    expect(ready.props.accessibilityLabel).toBe("Use this");
    await fireEvent.press(ready);
    expect(navigation.navigate.mock.calls[0][1].modelEstimate.per100gSources.phosphorus_mg).toBe("ai_estimate");
  });

  test("a failed estimate turns Use this back on, with the gaps unknown", async () => {
    mockLookup.mockResolvedValueOnce(cheese);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");
    await waitFor(() =>
      expect(screen.getByTestId("barcode-use").props.accessibilityState).toMatchObject({ disabled: false })
    );
    await fireEvent.press(screen.getByTestId("barcode-use"));
    expect(navigation.navigate.mock.calls[0][1].modelEstimate.per100g.phosphorus_mg).toBeNull();
  });

  test("Scan again while estimating discards the pending answer", async () => {
    const estimate = pendingEstimate();
    mockLookup.mockResolvedValue(cheese);
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    await scan("0021000604113");
    expect(await screen.findByTestId("barcode-estimating")).toBeTruthy();

    await fireEvent.press(screen.getByText("Scan again"));
    expect(screen.getByTestId("camera-view")).toBeTruthy();
    // The late answer lands on nothing: the scanner stays, no result appears.
    await act(async () => estimate.answer());
    expect(screen.getByTestId("barcode-scanner")).toBeTruthy();
    expect(screen.queryByTestId("barcode-found")).toBeNull();

    // The same code again is a fresh result with its own estimate (this one fails): not the old 820.
    await scan("0021000604113");
    await waitFor(() =>
      expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toBe(
        "Phosphorus. Not available. US labels rarely list phosphorus"
      )
    );
    expect(mockFillGaps).toHaveBeenCalledTimes(2);
  });
});

describe("<BarcodeScreen /> pinch to zoom (D-060)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** A synthetic touch event with fingers at these x positions. */
  const fingers = (...xs: number[]) => ({
    nativeEvent: { touches: xs.map((x, i) => ({ pageX: x, pageY: 300, identifier: i })) },
  });

  test("the viewfinder is wrapped in the pinch layer; a pinch zooms and a refocus resets it", async () => {
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    const viewfinder = screen.getByTestId("barcode-viewfinder");
    expect(viewfinder.props.pointerEvents).toBe("auto");
    expect(typeof viewfinder.props.onTouchMove).toBe("function");
    expect(mockCamera.props.zoom).toBe(0);

    await fireEvent(viewfinder, "touchStart", fingers(100, 200));
    await fireEvent(viewfinder, "touchMove", fingers(50, 250)); // ratio 2: half the range
    await act(async () => {
      jest.advanceTimersByTime(32);
    });
    expect(mockCamera.props.zoom).toBeCloseTo(0.5);

    await act(async () => mockFocus.refocus());
    expect(mockCamera.props.zoom).toBe(0);
  });

  test("a pinch starting on Back does not navigate", async () => {
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    const back = screen.getByLabelText("Back");
    await fireEvent(back, "touchStart", fingers(20, 220));
    await fireEvent.press(back);
    await fireEvent(back, "touchEnd", fingers());
    await fireEvent.press(back);
    await fireEvent.press(screen.getByTestId("barcode-type"));
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    await fireEvent.press(back);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });
});

describe("<BarcodeScreen /> lookup failures", () => {
  test("not found: says so, offers typing the name and scanning again", async () => {
    mockLookup.mockRejectedValueOnce(new BarcodeLookupError("not_found", "nope", { status: 404 }));
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0074323095126");

    expect(await screen.findByText("We couldn’t find a product for this barcode yet.")).toBeTruthy();
    expect(screen.getByText("Barcode 0074323095126")).toBeTruthy();
    await fireEvent.press(screen.getByText("Type the name instead"));
    expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { query: "" });

    await fireEvent.press(screen.getByText("Scan again"));
    expect(screen.getByTestId("camera-view")).toBeTruthy();
  });

  test("network: error with Try again (same code) and Back", async () => {
    mockLookup.mockRejectedValueOnce(new BarcodeLookupError("network", "down")).mockResolvedValueOnce(cheese);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(
      await screen.findByText("The product database didn’t answer, so we couldn’t look up this product.")
    ).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    await waitFor(() => expect(mockLookup).toHaveBeenLastCalledWith("0021000604113", { symbology: "ean13" }));
    expect(await screen.findByText("American slices")).toBeTruthy();
  });

  test("invalid response: its own message", async () => {
    mockLookup.mockRejectedValueOnce(new BarcodeLookupError("invalid_response", "bad"));
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(
      await screen.findByText("The product database sent an answer we couldn’t read. Try again in a moment.")
    ).toBeTruthy();
    await fireEvent.press(screen.getAllByText("Back")[screen.getAllByText("Back").length - 1]);
    expect(navigation.goBack).toHaveBeenCalled();
  });
});

describe("<BarcodeScreen /> offline (D-036)", () => {
  test("scanning is paused with a warning notice and the scanner callback is off", async () => {
    mockOnline = false;
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);

    expect(screen.getByTestId("barcode-offline")).toBeTruthy();
    expect(screen.getByText("Scanning is paused")).toBeTruthy();
    expect(mockCamera.props.onBarcodeScanned).toBeUndefined();
    expect(screen.queryByText("Hold the barcode in the window")).toBeNull();
    expect(mockLookup).not.toHaveBeenCalled();
  });
});

describe("<BarcodeScreen /> permission", () => {
  test("denied for good: explains, opens settings, offers typing", async () => {
    mockCamera.permission = { granted: false, canAskAgain: false, status: "denied" };
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);

    expect(screen.getByText("The camera is off for NutriScan")).toBeTruthy();
    await fireEvent.press(screen.getByText("Open settings"));
    expect(openSettings).toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Type the name instead"));
    expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { query: "" });
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });
});

describe("<BarcodeScreen /> Gujarati", () => {
  test("scanner and result render in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    mockLookup.mockResolvedValueOnce(cheese);
    const screen = await render(<BarcodeScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByText("બારકોડને આ ચોકઠામાં રાખો")).toBeTruthy();
    expect(screen.getByTestId("barcode-torch").props.accessibilityLabel).toBe("ટૉર્ચ");

    await scan("0021000604113");
    expect(await screen.findByText("1 સર્વિંગમાં (19 g)")).toBeTruthy();
    expect(screen.getByText("આ વાપરો")).toBeTruthy();
    expect(screen.getByTestId("barcode-phosphorus").props.accessibilityLabel).toContain("ઉપલબ્ધ નથી");
    // The screen is still mounted: switching back re-renders it, so let that settle inside act.
    await act(() => i18n.changeLanguage("en"));
  });
});

describe("phosphateAdditiveNames", () => {
  test("names the phosphate additives in a label list", () => {
    expect(phosphateAdditiveNames("Milk, salt, emulsifiers: sodium phosphate, E450, citric acid")).toEqual([
      "sodium phosphate",
      "E450",
    ]);
    expect(phosphateAdditiveNames("Water, sugar")).toEqual([]);
    expect(phosphateAdditiveNames(null)).toEqual([]);
  });
});
