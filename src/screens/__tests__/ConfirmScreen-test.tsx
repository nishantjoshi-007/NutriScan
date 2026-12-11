import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import ConfirmScreen from "../ConfirmScreen";
import { AiError } from "../../services/ai/errors";
import type { Recognition } from "../../services/recognitionService";
import type { NutritionLookup } from "../../services/nutritionLookupService";
import type { LookupEstimate, ModelEstimate } from "../../types/analysis";

let mockOnline = true;
const mockRecognize = jest.fn();
const mockLookup = jest.fn();

jest.mock("../../services/recognitionService", () => ({
  __esModule: true,
  default: { recognizeDish: (...a: unknown[]) => mockRecognize(...a) },
}));
jest.mock("../../services/nutritionLookupService", () => ({
  __esModule: true,
  default: { lookupNutrition: (...a: unknown[]) => mockLookup(...a) },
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

// A typed "Ask AI" answer: a pulse comes dry and cooked, and the text did not say which.
const dry: LookupEstimate = {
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
const cooked: LookupEstimate = {
  ...dry,
  per100g: { ...dry.per100g, kcal: 105, protein_g: 7, potassium_mg: 266, phosphorus_mg: 99, sodium_mg: 2 },
  state: "cooked",
  portionGrams: 150,
};
const lookup: NutritionLookup = {
  dishNameEn: "Split mung beans",
  dishNameGu: null,
  estimates: [dry, cooked],
  preselected: null,
  basis: "web",
  sources: ["fdc.nal.usda.gov"],
  searchSuggestionHtml: '<div class="chip">mung beans nutrition</div>',
};

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn(), popTo: jest.fn() } as any;
}
const routeOf = (params: object) => ({ key: "c", name: "Confirm", params }) as any;
const photo = { photoUri: "file:///plate.jpg" };

beforeEach(async () => {
  mockOnline = true;
  mockRecognize.mockReset().mockResolvedValue(recognition);
  mockLookup.mockReset().mockResolvedValue(lookup);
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
    expect(mockRecognize).toHaveBeenCalledWith({ photoUri: "file:///plate.jpg", language: "en" });
    expect(mockLookup).not.toHaveBeenCalled();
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

  test("with an AI reading the second button says it uses the AI estimate, and carries it on", async () => {
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    const none = await screen.findByTestId("confirm-none");
    expect(none).toHaveTextContent("None of these, use AI estimate");
    expect(screen.queryByText("None of these")).toBeNull();
    await fireEvent.press(none);
    expect(navigation.navigate).toHaveBeenCalledWith("Portion", {
      foodId: null,
      dishName: "Rotli",
      photoUri: "file:///plate.jpg",
      suggestedGrams: 80,
      modelEstimate: estimate,
      source: "camera",
    });
  });

  test("without an AI reading the second button is 'None of these' and goes to typing", async () => {
    mockRecognize.mockResolvedValue({ ...recognition, modelEstimate: null });
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(photo)} />);
    const none = await screen.findByTestId("confirm-none");
    expect(none).toHaveTextContent("None of these");
    expect(screen.queryByText(/use AI estimate/)).toBeNull();
    await fireEvent.press(none);
    expect(navigation.navigate).toHaveBeenCalledWith("TextSearch");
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

describe("<ConfirmScreen /> from typed text (Ask AI lookup)", () => {
  const typed = { query: " split mung beans " };

  test("looking up: says so, never asks 'Is this the dish?', and offers nothing to choose", async () => {
    mockLookup.mockReturnValue(new Promise(() => {}));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    expect(screen.getByTestId("confirm-loading")).toBeTruthy();
    expect(screen.getByText("Asking AI")).toBeTruthy();
    expect(screen.getByText("Searching the web for “split mung beans”…")).toBeTruthy();
    expect(screen.queryByText("Is this the dish?")).toBeNull();
    expect(screen.queryByText("Yes, continue")).toBeNull();
    expect(screen.queryByTestId("confirm-continue")).toBeNull();
    expect(mockLookup).toHaveBeenCalledWith({ text: "split mung beans", language: "en" });
    expect(mockRecognize).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  test("an answer replaces this screen with How much?, carrying every estimate and what the user must pick", async () => {
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledTimes(1));
    expect(navigation.replace).toHaveBeenCalledWith("Portion", {
      foodId: null,
      dishName: "Split mung beans",
      source: "text",
      // The whole answer, with what was typed.
      aiLookup: { ...lookup, query: "split mung beans" },
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
    // No candidates, no table rows, nothing to confirm.
    expect(screen.queryByTestId("confirm-candidates")).toBeNull();
    expect(screen.queryByTestId("candidate-0")).toBeNull();
  });

  test("a stated form and a Gujarati name are passed on; no chip when the answer has none", async () => {
    await i18n.changeLanguage("gu");
    mockLookup.mockResolvedValue({
      ...lookup,
      dishNameGu: "મગની દાળ",
      preselected: 1,
      basis: "memory",
      sources: [],
      searchSuggestionHtml: null,
    });
    const navigation = makeNavigation();
    await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledTimes(1));
    expect(mockLookup).toHaveBeenCalledWith({ text: "split mung beans", language: "gu" });
    const params = navigation.replace.mock.calls[0][1];
    expect(params.aiLookup).toMatchObject({
      preselected: 1,
      dishNameGu: "મગની દાળ",
      basis: "memory",
      sources: [],
      searchSuggestionHtml: null,
    });
  });

  test("no numbers found: one sentence, a way to type the name, and Back; never Portion", async () => {
    mockLookup.mockResolvedValue({ ...lookup, estimates: [], preselected: null });
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    // The food was named; it is the numbers that were not found, and the user has already typed.
    expect(await screen.findByText("The AI found no numbers for “split mung beans”.")).toBeTruthy();
    expect(screen.queryByText("Type the name instead")).toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();
    // Back to the search already under this screen, not a second copy on top of it.
    await fireEvent.press(screen.getByText("Change what you typed"));
    expect(navigation.popTo).toHaveBeenCalledWith("TextSearch");
    expect(navigation.navigate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("an AI error shows its message with Try again and Back; Try again looks up again", async () => {
    mockLookup.mockRejectedValueOnce(new AiError("timeout", "timed out"));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    expect(await screen.findByText(i18n.t("ai.errors.timeout"))).toBeTruthy();
    expect(screen.getByText("The lookup didn’t go through; please try again.")).toBeTruthy();
    expect(screen.getByText("Back")).toBeTruthy();
    expect(navigation.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Try again"));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("Portion", expect.any(Object)));
    expect(mockLookup).toHaveBeenCalledTimes(2);
  });

  test("offline: waits with what was typed and a notice, then looks up by itself when back online", async () => {
    mockOnline = false;
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    expect(screen.getByText("Asking AI")).toBeTruthy();
    expect(screen.getByText("You typed “split mung beans”")).toBeTruthy();
    expect(screen.getByTestId("confirm-offline-notice")).toHaveTextContent(
      "Asking AI needs a connection. What you typed stays here; it is looked up by itself when you’re back online."
    );
    expect(screen.getByLabelText("Ask AI").props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockLookup).not.toHaveBeenCalled();

    mockOnline = true;
    await screen.rerender(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("Portion", expect.any(Object)));
  });

  test("a connection that flickers during the lookup does not start it again: the answer in flight is used", async () => {
    let answer: (value: unknown) => void = () => {};
    mockLookup.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(1));

    mockOnline = false;
    await screen.rerender(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    mockOnline = true;
    await screen.rerender(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await act(async () => answer(lookup));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("Portion", expect.any(Object)));
    // One lookup, one billed search.
    expect(mockLookup).toHaveBeenCalledTimes(1);
  });

  test("an answer that arrives after the screen is gone is dropped", async () => {
    let answer: (value: unknown) => void = () => {};
    mockLookup.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(1));

    await screen.unmount();
    await act(async () => answer(lookup));
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  test("a failure that arrives after the screen is gone is dropped too", async () => {
    let fail: (error: unknown) => void = () => {};
    mockLookup.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(1));

    await screen.unmount();
    await act(async () => fail(new AiError("timeout", "timed out")));
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  test("a language switch during the lookup starts it again; only the second answer is used", async () => {
    let answerFirst: (value: unknown) => void = () => {};
    let answerSecond: (value: unknown) => void = () => {};
    mockLookup
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockReturnValueOnce(new Promise((resolve) => (answerSecond = resolve)));
    const navigation = makeNavigation();
    await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(1));

    await act(async () => {
      await i18n.changeLanguage("gu");
    });
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(2));
    expect(mockLookup).toHaveBeenLastCalledWith({ text: "split mung beans", language: "gu" });

    // The English answer comes in late: it belongs to a run that was replaced.
    await act(async () => answerFirst({ ...lookup, dishNameEn: "First answer" }));
    expect(navigation.replace).not.toHaveBeenCalled();

    await act(async () => answerSecond({ ...lookup, dishNameGu: "મગની દાળ" }));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledTimes(1));
    expect(navigation.replace.mock.calls[0][1]).toMatchObject({
      dishName: "Split mung beans",
      aiLookup: { dishNameGu: "મગની દાળ" },
    });
  });

  test("a connection that drops during the lookup goes back to waiting, not to an error", async () => {
    let fail: (error: unknown) => void = () => {};
    mockLookup.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    const navigation = makeNavigation();
    const screen = await render(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(1));

    mockOnline = false;
    await screen.rerender(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await act(async () => fail(new AiError("network", "failed")));
    expect(screen.getByTestId("confirm-offline-notice")).toBeTruthy();
    expect(screen.queryByTestId("confirm-error")).toBeNull();

    mockOnline = true;
    await screen.rerender(<ConfirmScreen navigation={navigation} route={routeOf(typed)} />);
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("Portion", expect.any(Object)));
    expect(mockLookup).toHaveBeenCalledTimes(2);
  });

  test("a network failure while online is an error with Try again, not an endless wait", async () => {
    mockLookup.mockRejectedValueOnce(new AiError("network", "failed"));
    const screen = await render(<ConfirmScreen navigation={makeNavigation()} route={routeOf(typed)} />);
    expect(await screen.findByText(i18n.t("ai.errors.network"))).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
    expect(mockLookup).toHaveBeenCalledTimes(1);
  });

  test("an empty query goes to Type a dish; a barcode goes to the scanner", async () => {
    const navigation = makeNavigation();
    await render(<ConfirmScreen navigation={navigation} route={routeOf({ query: "" })} />);
    expect(navigation.replace).toHaveBeenCalledWith("TextSearch");
    expect(mockRecognize).not.toHaveBeenCalled();
    expect(mockLookup).not.toHaveBeenCalled();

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
    expect(screen.getByText("આમાંથી કોઈ નહીં, AI નો અંદાજ વાપરો")).toBeTruthy();
    expect(mockRecognize).toHaveBeenCalledWith(expect.objectContaining({ language: "gu" }));
  });
});
