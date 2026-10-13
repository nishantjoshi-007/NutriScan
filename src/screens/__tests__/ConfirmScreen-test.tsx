import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import ConfirmScreen from "../ConfirmScreen";
import { AiError } from "../../services/ai/errors";
import type { Recognition } from "../../services/recognitionService";
import type { ModelEstimate } from "../../types/analysis";

let mockOnline = true;
const mockRecognize = jest.fn();

jest.mock("../../services/recognitionService", () => ({
  __esModule: true,
  default: { recognizeDish: (...a: unknown[]) => mockRecognize(...a) },
}));
jest.mock("../../services/peopleService", () => ({
  __esModule: true,
  default: {
    getActivePerson: jest.fn(() => Promise.resolve({ id: "p1", name: "Mummy", createdAt: "2026-10-01T00:00:00Z" })),
  },
}));
jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    ReactModule.useEffect(() => cb(), [cb]);
  },
}));

const estimate: ModelEstimate = {
  dishName: "Rotli",
  per100g: {
    kcal: 300,
    protein_g: 8,
    carbs_g: 50,
    fat_g: 6,
    potassium_mg: 200,
    phosphorus_mg: 160,
    sodium_mg: 300,
    calcium_mg: null,
    magnesium_mg: null,
  },
  ingredients: ["wheat flour", "water", "ghee"],
  portionGrams: 80,
};

const recognition: Recognition = {
  candidates: [
    { foodId: "fndds:chapati", nameEn: "Chapati", nameGu: "રોટલી", quality: "reference", matchedBy: "exact" },
    { foodId: "indb:thepla", nameEn: "Thepla", nameGu: "થેપલા", quality: "uncurated", matchedBy: "alias" },
    { foodId: "household:bhakri", nameEn: "Bhakri", nameGu: null, quality: "household", matchedBy: "alias" },
    { foodId: null, nameEn: "Rotli", nameGu: "રોટલી", quality: "model", matchedBy: "model" },
  ],
  modelEstimate: estimate,
  portionGrams: 80,
  ingredients: estimate.ingredients,
  reasoning: "Two pieces on a plate.",
};

const aiOnly: Recognition = {
  ...recognition,
  candidates: [{ foodId: null, nameEn: "Handvo", nameGu: null, quality: "model", matchedBy: "model" }],
  modelEstimate: { ...estimate, dishName: "Handvo", portionGrams: 150 },
  portionGrams: 150,
};

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn() } as any;
}
const routeOf = (params: object) => ({ key: "c", name: "Confirm", params }) as any;
const photo = { photoUri: "file:///plate.jpg" };

beforeEach(async () => {
  mockOnline = true;
  mockRecognize.mockReset().mockResolvedValue(recognition);
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<ConfirmScreen /> from a photo", () => {
  test("loading: the photo, a skeleton and a disabled continue button", async () => {
    mockRecognize.mockReturnValue(new Promise(() => {}));
    const screen = await render(<ConfirmScreen navigation={makeNavigation()} route={routeOf(photo)} />);
    expect(screen.getByTestId("confirm-loading")).toBeTruthy();
    expect(screen.getByText("Looking at your photo…")).toBeTruthy();
    expect(screen.getByTestId("photo-thumb", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText("Yes, continue").props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockRecognize).toHaveBeenCalledWith({ photoUri: "file:///plate.jpg", text: undefined, language: "en" });
  });

  test("lists the table candidates with their source; the first is chosen and continues to Portion", async () => {
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);

    expect(await screen.findByText("Is this the dish?")).toBeTruthy();
    expect(screen.getByLabelText("Chapati, રોટલી, Verified table").props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(screen.getByLabelText("Thepla, થેપલા, Estimate, INDB")).toBeTruthy();
    expect(screen.getByLabelText("Bhakri, Household recipe")).toBeTruthy();
    // The model's own reading is not listed; it is behind "None of these".
    expect(screen.queryByText("AI only")).toBeNull();

    await fireEvent.press(screen.getByTestId("confirm-continue"));
    expect(navigation.navigate).toHaveBeenCalledWith("Portion", {
      foodId: "fndds:chapati",
      dishName: "Chapati",
      photoUri: "file:///plate.jpg",
      suggestedGrams: 80,
      source: "camera",
    });
  });

  test("picking another candidate names it on the button", async () => {
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    await fireEvent.press(await screen.findByTestId("candidate-2"));
    expect(screen.getByText("Continue with Bhakri")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("confirm-continue"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Portion",
      expect.objectContaining({ foodId: "household:bhakri", dishName: "Bhakri" })
    );
  });

  test("None of these goes on with the model's reading, flagged by carrying the estimate", async () => {
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    await fireEvent.press(await screen.findByTestId("confirm-none"));
    expect(navigation.navigate).toHaveBeenCalledWith("Portion", {
      foodId: null,
      dishName: "Rotli",
      photoUri: "file:///plate.jpg",
      suggestedGrams: 80,
      modelEstimate: estimate,
      source: "camera",
    });
  });

  test("only the AI's reading: says the numbers will be an estimate", async () => {
    mockRecognize.mockResolvedValue(aiOnly);
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    expect(await screen.findByText("The numbers will be an AI estimate")).toBeTruthy();
    expect(screen.getByLabelText("Handvo, AI only")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("confirm-continue"));
    expect(navigation.navigate).toHaveBeenCalledWith(
      "Portion",
      expect.objectContaining({
        foodId: null,
        dishName: "Handvo",
        suggestedGrams: 150,
        modelEstimate: aiOnly.modelEstimate,
      })
    );
  });

  test("no dish found: one sentence and a way to type the name", async () => {
    mockRecognize.mockResolvedValue({ ...aiOnly, modelEstimate: null });
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    expect(await screen.findByText("NutriScan couldn’t find a dish in this photo.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Type the name instead"));
    expect(navigation.navigate).toHaveBeenCalledWith("TextSearch");
  });

  test("an AI error shows its message with Try again and Back", async () => {
    mockRecognize.mockRejectedValueOnce(new AiError("timeout", "timed out"));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    expect(await screen.findByText(i18n.t("ai.errors.timeout"))).toBeTruthy();
    expect(screen.getByText("The photo check didn’t go through; please try again.")).toBeTruthy();

    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Is this the dish?")).toBeTruthy();
    expect(mockRecognize).toHaveBeenCalledTimes(2);
  });

  test("offline: waits with a notice and a disabled button, then checks by itself when back online", async () => {
    mockOnline = false;
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    expect(screen.getByTestId("confirm-offline-notice")).toBeTruthy();
    expect(screen.getByLabelText("Check this photo").props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockRecognize).not.toHaveBeenCalled();

    mockOnline = true;
    await screen.rerender(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    await waitFor(() => expect(mockRecognize).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("candidate-0")).toBeTruthy();
  });

  test("a network failure while online is an error with Try again, not an endless wait", async () => {
    mockRecognize.mockRejectedValueOnce(new AiError("network", "failed"));
    const screen = await render(<ConfirmScreen navigation={makeNavigation()} route={routeOf(photo)} />);
    expect(await screen.findByText(i18n.t("ai.errors.network"))).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
    expect(mockRecognize).toHaveBeenCalledTimes(1);
  });
});

describe("<ConfirmScreen /> from text", () => {
  test("shows what was typed and asks recognition with the text", async () => {
    const screen = await render(<ConfirmScreen navigation={makeNavigation()} route={routeOf({ query: " dal " })} />);
    expect(await screen.findByText("You typed “dal”")).toBeTruthy();
    expect(mockRecognize).toHaveBeenCalledWith({ photoUri: undefined, text: "dal", language: "en" });
    expect(screen.getByText("Matched by name; the numbers come from the food table.")).toBeTruthy();
  });

  test("an empty query goes to Type a dish; a barcode goes to the scanner", async () => {
    const navigation = makeNavigation();
    await render(<ConfirmScreen navigation={navigation} route={routeOf({ query: "" })} />);
    expect(navigation.replace).toHaveBeenCalledWith("TextSearch");
    expect(mockRecognize).not.toHaveBeenCalled();

    const nav2 = makeNavigation();
    await render(<ConfirmScreen navigation={nav2} route={routeOf({ barcode: "123" })} />);
    expect(nav2.replace).toHaveBeenCalledWith("Barcode");
  });
});

describe("<ConfirmScreen /> Gujarati", () => {
  test("names and labels in Gujarati, recognition asked in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<ConfirmScreen navigation={makeNavigation()} route={routeOf(photo)} />);
    expect(await screen.findByText("શું આ જ વાનગી છે?")).toBeTruthy();
    expect(screen.getByText("રોટલી")).toBeTruthy();
    expect(screen.getByText("હા, આગળ વધો")).toBeTruthy();
    expect(screen.getByText("આમાંથી કોઈ નહીં")).toBeTruthy();
    expect(mockRecognize).toHaveBeenCalledWith(expect.objectContaining({ language: "gu" }));
  });
});
