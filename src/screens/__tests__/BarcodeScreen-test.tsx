import React from "react";
import { Linking } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import BarcodeScreen, { BARCODE_TYPES, phosphateAdditiveNames } from "../BarcodeScreen";
import { BarcodeLookupError, type BarcodeProduct } from "../../services/barcodeService";

let mockOnline = true;
const mockCamera: {
  permission: { granted: boolean; canAskAgain: boolean; status: string } | null;
  props: Record<string, any>;
} = { permission: null, props: {} };
const mockLookup = jest.fn();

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

const cheese: BarcodeProduct = {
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
  ingredientsText: "Milk, whey, salt, emulsifier: sodium phosphate, lactic acid",
  source: "openfoodfacts",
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
    expect(mockLookup).toHaveBeenCalledWith("0021000604113");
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
    expect(screen.getByText("From the package label · Open Food Facts")).toBeTruthy();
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
        per100g: cheese.per100g,
        ingredients: [cheese.ingredientsText],
        portionGrams: 19,
      },
      source: "barcode",
      barcode: cheese.code,
    });
  });

  test("values are shown at display precision: 150.4 mg reads 150 mg, 3.04 g reads 3 g", async () => {
    mockLookup.mockResolvedValueOnce({
      ...cheese,
      servingGrams: null,
      per100g: { ...cheese.per100g, potassium_mg: 150.4, sodium_mg: 140.6, protein_g: 3.04 },
    });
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

describe("<BarcodeScreen /> lookup failures", () => {
  test("not found: says so, offers typing the name and scanning again", async () => {
    mockLookup.mockRejectedValueOnce(new BarcodeLookupError("not_found", "nope", { status: 404 }));
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0074323095126");

    expect(await screen.findByText("This barcode isn’t in Open Food Facts yet.")).toBeTruthy();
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

    expect(await screen.findByText("Open Food Facts didn’t answer, so we couldn’t look up this product.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    await waitFor(() => expect(mockLookup).toHaveBeenLastCalledWith("0021000604113"));
    expect(await screen.findByText("American slices")).toBeTruthy();
  });

  test("invalid response: its own message", async () => {
    mockLookup.mockRejectedValueOnce(new BarcodeLookupError("invalid_response", "bad"));
    const navigation = makeNavigation();
    const screen = await render(<BarcodeScreen navigation={navigation} route={route} />);
    await scan("0021000604113");

    expect(
      await screen.findByText("Open Food Facts sent an answer we couldn’t read. Try again in a moment.")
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
