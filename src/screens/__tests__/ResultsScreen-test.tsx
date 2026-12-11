import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import ResultsScreen from "../ResultsScreen";
import { NUTRIENT_KEYS } from "../../services/db/foodSchema";
import type { Food, Nutrients } from "../../services/foodTableService";
import type { ModelEstimate } from "../../types/analysis";
import type { NutritionData } from "../../types/nutrition";
import type { SearchHistoryItem } from "../../types/searchHistory";
import { historyResultsParams } from "../../navigation/historyResults";

let mockOnline = true;
const mockGetById = jest.fn();
const mockPeople = {
  usualDayTotals: jest.fn(),
  getLimits: jest.fn(),
  listUsualDay: jest.fn(),
  addUsualDayItem: jest.fn(),
};
const mockSaveSearch = jest.fn();
const mockExplain = jest.fn();

jest.mock("../../services/foodTableService", () => ({
  __esModule: true,
  default: { getById: (...a: unknown[]) => mockGetById(...a) },
}));
jest.mock("../../services/peopleService", () => ({
  __esModule: true,
  default: {
    usualDayTotals: (...a: unknown[]) => mockPeople.usualDayTotals(...a),
    getLimits: (...a: unknown[]) => mockPeople.getLimits(...a),
    listUsualDay: (...a: unknown[]) => mockPeople.listUsualDay(...a),
    addUsualDayItem: (...a: unknown[]) => mockPeople.addUsualDayItem(...a),
  },
}));
jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: { saveSearch: (...a: unknown[]) => mockSaveSearch(...a) },
}));
jest.mock("../../services/explanationService", () => ({
  __esModule: true,
  default: { explainResult: (...a: unknown[]) => mockExplain(...a) },
}));
jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
}));
/**
 * `refocus()` re-runs every focus effect (the usual day), as when the screen comes back from the
 * usual-day editor.
 */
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

function nutrients(values: Partial<Nutrients>): Nutrients {
  const out = {} as Nutrients;
  for (const k of NUTRIENT_KEYS) out[k] = null;
  return { ...out, ...values };
}

// Per 100 g; at 80 g: K 157 (medium), P 126 (medium), Na 238 (medium), protein 6.4 g.
const chapati: Food = {
  id: "fndds:chapati",
  nameEn: "Chapati",
  nameGu: "રોટલી",
  source: "fndds",
  sourceId: "1",
  licence: "CC0",
  category: null,
  dataQuality: "reference",
  per100g: nutrients({
    kcal: 300,
    protein_g: 8,
    potassium_mg: 196,
    phosphorus_mg: 158,
    sodium_mg: 298,
    calcium_mg: 15,
    magnesium_mg: 20,
  }),
  portions: [
    { labelEn: "1 piece", labelGu: "1 નંગ", grams: 40 },
    { labelEn: "2 pieces", labelGu: "2 નંગ", grams: 80 },
  ],
};

const estimate: ModelEstimate = {
  dishName: "Handvo",
  per100g: {
    kcal: 200,
    protein_g: 6,
    carbs_g: 25,
    fat_g: 8,
    potassium_mg: 100,
    phosphorus_mg: 60,
    sodium_mg: 80,
    calcium_mg: null,
    magnesium_mg: null,
  },
  ingredients: ["rice", "lentils", "baking soda", "sodium phosphate"],
  portionGrams: 150,
};

const limits = { calories: 2000, potassium: 2000, phosphorus: 800, sodium: 2000, protein: 40 };
const usualTotals = { calories: 1500, potassium_mg: 1420, phosphorus_mg: 610, sodium_mg: 1560, protein_g: 34 };

function makeNavigation(routes: { name: string; params?: object }[] = []) {
  return {
    navigate: jest.fn(),
    goBack: jest.fn(),
    popTo: jest.fn(),
    reset: jest.fn(),
    getState: () => ({ routes }),
  } as any;
}
const routeOf = (params: object) => ({ key: "r", name: "Results", params }) as any;

const v2Params = { source: "camera", weight: 80, grams: 80, foodId: "fndds:chapati", photoUri: "file:///p.jpg" };

beforeEach(async () => {
  mockOnline = true;
  mockGetById.mockReset().mockResolvedValue(chapati);
  mockPeople.usualDayTotals.mockReset().mockResolvedValue(usualTotals);
  mockPeople.getLimits.mockReset().mockResolvedValue(limits);
  mockPeople.listUsualDay.mockReset().mockResolvedValue([{ id: "i1" }]);
  mockPeople.addUsualDayItem.mockReset().mockResolvedValue({ id: "i2" });
  mockSaveSearch.mockReset().mockResolvedValue("h1");
  mockExplain.mockReset().mockResolvedValue({ text: "Chapati has a medium amount of potassium." });
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<ResultsScreen /> verified table dish", () => {
  test("shows the dish, portion, verified source, verdict, headline numbers and the usual-day fit", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);

    expect(await screen.findByText("Chapati")).toBeTruthy();
    expect(screen.getByText("2 pieces · 80 g")).toBeTruthy();
    expect(screen.getByText("Verified numbers, from USDA FoodData Central")).toBeTruthy();
    expect(mockGetById).toHaveBeenCalledWith("fndds:chapati");
    // Verdict from verdict.ts: all three medium, but the day goes over for protein (below), so the
    // block says "Over for today" with protein as the driver, never the serving word.
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(
      /^Verdict\. Over for today\. .*Over for today: Protein/
    );
    expect(screen.queryByText("Caution")).toBeNull();
    expect(screen.getByLabelText("Potassium, 157 mg, Medium")).toBeTruthy();
    expect(screen.getByLabelText("Phosphorus, 126 mg, Medium")).toBeTruthy();
    // Usual day 1,420 + 157 of 2,000 mg.
    expect(
      await screen.findByLabelText("Potassium: usual day 1,420 plus this portion 157 makes 1,577 of 2,000 mg")
    ).toBeTruthy();
    // Protein: usual 34 g + 6.4 g = 40.4 g, over the 40 g limit (results.html shows the same case).
    expect(screen.getByText("On top of the usual day, this goes over the daily limit for protein.")).toBeTruthy();
    expect(screen.getByTestId("gauge-protein-bead")).toBeTruthy();
    // PRAL line and an unknown additive flag (the table has no ingredient list).
    expect(screen.getByTestId("results-pral")).toBeTruthy();
    expect(screen.getByTestId("results-additive-unknown")).toBeTruthy();
    // One person (D-059): no person chip, and the day is read without a person id.
    expect(screen.queryByText(/person/i)).toBeNull();
    expect(mockPeople.usualDayTotals).toHaveBeenCalledWith();
    expect(mockPeople.getLimits).toHaveBeenCalledWith();
  });

  test("says the portion fits when every nutrient stays within the limit", async () => {
    mockPeople.usualDayTotals.mockResolvedValue({ ...usualTotals, protein_g: 20 });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Fits on top of the usual day.")).toBeTruthy();
    expect(screen.queryByTestId("gauge-protein-bead")).toBeNull();
    // Within the day: the serving word is unchanged.
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Caution\./);
    expect(screen.queryByText("Over for today")).toBeNull();
  });

  test("a low serving that takes the day over a limit reads 'Over for today', never 'Safe'", async () => {
    // At 80 g: K 80, P 40, Na 80 mg (all low); protein 8 g on top of 34 g goes over 40 g.
    mockGetById.mockResolvedValue({
      ...chapati,
      per100g: nutrients({ kcal: 300, protein_g: 10, potassium_mg: 100, phosphorus_mg: 50, sodium_mg: 100 }),
    });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Over for today")).toBeTruthy();
    expect(screen.getByLabelText("Potassium, 80 mg, Low")).toBeTruthy();
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.getByText("Over for today: Protein")).toBeTruthy();
    const label = screen.getByTestId("results-verdict").props.accessibilityLabel;
    expect(label).toMatch(
      /^Verdict\. Over for today\. On top of the usual day, this goes over the daily limit for protein\./
    );
    expect(label).not.toMatch(/Safe/);
  });

  test("a high serving that takes the day over still reads 'Avoid'", async () => {
    // At 80 g: K 320 mg (high); protein 6.4 g on top of 34 g goes over 40 g.
    mockGetById.mockResolvedValue({ ...chapati, per100g: { ...chapati.per100g, potassium_mg: 400 } });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(
      await screen.findByText("On top of the usual day, this goes over the daily limit for protein.")
    ).toBeTruthy();
    expect(screen.getByText("Avoid")).toBeTruthy();
    expect(screen.queryByText("Over for today")).toBeNull();
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Avoid\./);
  });

  test("coming back from the usual-day editor re-reads the day", async () => {
    mockPeople.listUsualDay.mockResolvedValue([]);
    mockPeople.usualDayTotals.mockResolvedValue({
      calories: null,
      potassium_mg: null,
      phosphorus_mg: null,
      sodium_mg: null,
      protein_g: null,
    });
    const navigation = makeNavigation();
    const screen = await render(<ResultsScreen navigation={navigation} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Set up the usual day to see whether this fits today.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Set up usual day"));
    expect(navigation.navigate).toHaveBeenCalledWith("UsualDay");

    // The day is set up on UsualDay; Results gains focus again.
    mockPeople.listUsualDay.mockResolvedValue([{ id: "i1" }]);
    mockPeople.usualDayTotals.mockResolvedValue({ ...usualTotals, protein_g: 20 });
    await act(async () => mockFocus.refocus());

    expect(await screen.findByText("Fits on top of the usual day.")).toBeTruthy();
    expect(
      screen.getByLabelText("Potassium: usual day 1,420 plus this portion 157 makes 1,577 of 2,000 mg")
    ).toBeTruthy();
    expect(screen.queryByText("Set up usual day")).toBeNull();
  });

  test("a usual day that fails to load says so, and Try again re-reads it", async () => {
    mockPeople.usualDayTotals.mockRejectedValueOnce(new Error("db"));
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Couldn’t load the usual day.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(
      await screen.findByLabelText("Potassium: usual day 1,420 plus this portion 157 makes 1,577 of 2,000 mg")
    ).toBeTruthy();
  });

  test("loads the AI explanation after the numbers and marks it as written by AI", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Chapati has a medium amount of potassium.")).toBeTruthy();
    expect(screen.getByText("Written by AI")).toBeTruthy();
    const input = mockExplain.mock.calls[0][0];
    expect(input).toMatchObject({ dishName: "Chapati", grams: 80, numbersSource: "reference", language: "en" });
    expect(input.dayFit.potassium.status).toBe("within");
    expect(input.dayFit.protein.status).toBe("over");
  });

  test("a changed usual day hides the old explanation and fetches a new one", async () => {
    mockExplain
      .mockReset()
      .mockResolvedValueOnce({ text: "Explanation for the old day." })
      .mockResolvedValueOnce({ text: "Explanation for the new day." });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Explanation for the old day.")).toBeTruthy();

    mockPeople.usualDayTotals.mockResolvedValue({ ...usualTotals, potassium_mg: 1950, protein_g: 10 });
    await act(async () => mockFocus.refocus());

    expect(await screen.findByText("Explanation for the new day.")).toBeTruthy();
    expect(screen.queryByText("Explanation for the old day.")).toBeNull();
    expect(mockExplain).toHaveBeenCalledTimes(2);
    const second = mockExplain.mock.calls[1][0];
    // 1,950 + 157 mg goes over; protein 10 + 6.4 g stays within.
    expect(second.dayFit.potassium.status).toBe("over");
    expect(second.dayFit.protein.status).toBe("within");
  });

  test("coming back to the same usual day keeps the explanation without asking again", async () => {
    mockExplain.mockReset().mockResolvedValue({ text: "Explanation for the day." });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Explanation for the day.")).toBeTruthy();

    await act(async () => mockFocus.refocus());

    expect(await screen.findByText("Explanation for the day.")).toBeTruthy();
    await waitFor(() => expect(mockPeople.usualDayTotals).toHaveBeenCalledTimes(2));
    expect(mockExplain).toHaveBeenCalledTimes(1);
  });

  test("an explanation that fails shows nothing", async () => {
    mockExplain.mockResolvedValue({ text: null });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    await screen.findByText("Chapati");
    await waitFor(() => expect(mockExplain).toHaveBeenCalled());
    expect(screen.queryByText("What this means")).toBeNull();
    expect(screen.queryByText("Written by AI")).toBeNull();
  });

  test("offline: the local numbers render and the explanation is skipped", async () => {
    mockOnline = false;
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Chapati")).toBeTruthy();
    expect(screen.getByLabelText("Potassium, 157 mg, Medium")).toBeTruthy();
    expect(mockExplain).not.toHaveBeenCalled();
  });

  test("Save writes the analysis to history and flips to Saved", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    await screen.findByText("Chapati");
    await fireEvent.press(screen.getByTestId("results-save"));

    expect(await screen.findByText("Saved")).toBeTruthy();
    const saved = mockSaveSearch.mock.calls[0][0];
    expect(saved).toMatchObject({
      foodName: "Chapati",
      weight: 80,
      imageUri: "file:///p.jpg",
      searchType: "food_scan",
      analysis: { foodId: "fndds:chapati", grams: 80, source: "camera", band: "medium", dishNameGu: "રોટલી" },
    });
    expect(saved.nutritionData.minerals.potassium).toBeCloseTo(156.8);
    expect(saved.nutritionData.renalDiet.overallSafetyFlag).toBe("caution");
  });

  test("a recipe check is saved as a recipe, not a text search", async () => {
    const screen = await render(
      <ResultsScreen navigation={makeNavigation()} route={routeOf({ ...v2Params, source: "recipe" })} />
    );
    await screen.findByText("Chapati");
    await fireEvent.press(screen.getByTestId("results-save"));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(mockSaveSearch.mock.calls[0][0]).toMatchObject({ searchType: "recipe", analysis: { source: "recipe" } });
  });

  test("a barcode check stores its code with the analysis", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({
          source: "barcode",
          weight: 19,
          grams: 19,
          foodId: null,
          modelEstimate: estimate,
          barcode: "0021000604113",
        })}
      />
    );
    await screen.findByText("Handvo");
    await fireEvent.press(screen.getByTestId("results-save"));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(mockSaveSearch.mock.calls[0][0]).toMatchObject({
      searchType: "barcode",
      analysis: { source: "barcode", barcode: "0021000604113" },
    });
  });

  test("a failed save says so where the user is looking", async () => {
    mockSaveSearch.mockResolvedValue(null);
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    await screen.findByText("Chapati");
    await fireEvent.press(screen.getByTestId("results-save"));
    expect(await screen.findByText("Couldn’t save this check to history. Try again.")).toBeTruthy();
  });

  test("Add to usual day adds the food to the usual day", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    await screen.findByText("Chapati");
    await fireEvent.press(await screen.findByTestId("results-add-usual"));
    expect(mockPeople.addUsualDayItem).toHaveBeenCalledWith({ foodId: "fndds:chapati", grams: 80 });
    expect(await screen.findByText("Added to usual day")).toBeTruthy();
  });

  test("Not this dish goes back to the dish confirmation; Scan again restarts at the camera", async () => {
    const confirmParams = { photoUri: "file:///p.jpg" };
    const navigation = makeNavigation([
      { name: "Home" },
      { name: "Confirm", params: confirmParams },
      { name: "Portion" },
      { name: "Results" },
    ]);
    const screen = await render(<ResultsScreen navigation={navigation} route={routeOf(v2Params)} />);
    await screen.findByText("Chapati");

    await fireEvent.press(screen.getByTestId("results-not-this"));
    expect(navigation.popTo).toHaveBeenCalledWith("Confirm", confirmParams);

    await fireEvent.press(screen.getByTestId("results-scan-again"));
    expect(navigation.reset).toHaveBeenCalledWith({ index: 1, routes: [{ name: "Home" }, { name: "Camera" }] });
  });

  test("Gujarati: the table's Gujarati name and translated labels", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    expect(await screen.findByText("રોટલી")).toBeTruthy();
    expect(screen.getByText("2 નંગ · 80 ગ્રા")).toBeTruthy();
    expect(screen.getByText("ચકાસેલા આંકડા, USDA FoodData Central માંથી")).toBeTruthy();
    expect(screen.getByText("સાચવો")).toBeTruthy();
  });
});

describe("<ResultsScreen /> unknown values are never safe", () => {
  test("a missing potassium value makes the verdict unknown and the card 'Not available'", async () => {
    mockGetById.mockResolvedValue({
      ...chapati,
      per100g: nutrients({ protein_g: 2, potassium_mg: null, phosphorus_mg: 20, sodium_mg: 10 }),
    });
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(v2Params)} />);
    await screen.findByText("Chapati");

    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Not available/);
    expect(screen.getByLabelText("Potassium. Not available")).toBeTruthy();
    expect(screen.queryByText("Safe")).toBeNull();
    // Full nutrition: oxalate and purines are always "Not available"; unknown rows say so too.
    await fireEvent.press(screen.getByTestId("results-full-toggle"));
    expect(screen.getByLabelText("Oxalates: Not available")).toBeTruthy();
    expect(screen.getByLabelText("Purines: Not available")).toBeTruthy();
    // The full-nutrition row and the potassium gauge both say it.
    expect(screen.getAllByLabelText("Potassium: Not available").length).toBe(2);
    expect(screen.getByLabelText("Calories: Not available")).toBeTruthy();
  });

  test("an empty usual day shows unknown gauges and a set-up action, not a fit", async () => {
    mockPeople.listUsualDay.mockResolvedValue([]);
    mockPeople.usualDayTotals.mockResolvedValue({
      calories: null,
      potassium_mg: null,
      phosphorus_mg: null,
      sodium_mg: null,
      protein_g: null,
    });
    const navigation = makeNavigation();
    const screen = await render(<ResultsScreen navigation={navigation} route={routeOf(v2Params)} />);
    expect(await screen.findByText("Set up the usual day to see whether this fits today.")).toBeTruthy();
    expect(screen.getByLabelText("Potassium: Not available")).toBeTruthy();
    expect(screen.queryByText("Fits on top of the usual day.")).toBeNull();
    await fireEvent.press(screen.getByText("Set up usual day"));
    expect(navigation.navigate).toHaveBeenCalledWith("UsualDay");
  });
});

describe("<ResultsScreen /> estimates and labels", () => {
  test("a model estimate is flagged and approximate; its guessed ingredients never set the additive flag", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({ source: "camera", weight: 150, grams: 150, foodId: null, modelEstimate: estimate })}
      />
    );
    expect(await screen.findByText("Handvo")).toBeTruthy();
    expect(mockGetById).not.toHaveBeenCalled();
    expect(screen.getByText("AI estimate, not verified")).toBeTruthy();
    expect(screen.getByText(/These numbers are the AI’s estimate, not from the food table/)).toBeTruthy();
    // A photo reading has no web basis, no form, no sources and no search chip.
    expect(screen.queryByText("AI estimate from web sources, not verified")).toBeNull();
    expect(screen.queryByTestId("results-form-line")).toBeNull();
    expect(screen.queryByTestId("results-web-sources")).toBeNull();
    expect(screen.queryByTestId("results-search-suggestion")).toBeNull();
    expect(screen.getByText("≈150")).toBeTruthy();
    // "sodium phosphate" is in the model's guessed ingredients, but only a package label can show it.
    expect(screen.getByTestId("results-additive-unknown")).toBeTruthy();
    expect(screen.queryByTestId("results-additive-present")).toBeNull();
    await waitFor(() => expect(mockExplain).toHaveBeenCalled());
    expect(mockExplain.mock.calls[0][0]).toMatchObject({ additive: "unknown", numbersSource: "model" });
    // No food-table row: it cannot be added to the usual day.
    expect(screen.queryByTestId("results-add-usual")).toBeNull();
  });

  test("a package label reads as label data, never as an AI estimate", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({
          source: "barcode",
          weight: 19,
          grams: 19,
          foodId: null,
          modelEstimate: {
            ...estimate,
            dishName: "American slices",
            per100g: { ...estimate.per100g, phosphorus_mg: null },
            ingredients: ["Milk, whey, salt, emulsifier: sodium phosphate"],
          },
        })}
      />
    );
    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(screen.getByText("From the package label")).toBeTruthy();
    // The label's own ingredient text is the one source the additive flag is read from.
    expect(screen.getByTestId("results-additive-present")).toBeTruthy();
    await waitFor(() => expect(mockExplain).toHaveBeenCalled());
    expect(mockExplain.mock.calls[0][0]).toMatchObject({ additive: "present", numbersSource: "label" });
    expect(mockExplain.mock.calls[0][0]).not.toHaveProperty("estimatedKeys");
    expect(screen.queryByText("AI estimate, not verified")).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.getByLabelText("Phosphorus. Not available. US labels rarely list phosphorus")).toBeTruthy();
  });
});

describe("<ResultsScreen /> typed Ask AI estimate (D-061)", () => {
  // Per 100 g; at 50 g: K 625, P 185, Na 8.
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
  const CHIP = '<a class="chip" href="https://www.google.com/search?q=mung">mung beans nutrition</a>';
  const webSources = ["fdc.nal.usda.gov", "ifct2017.com"];
  const lookupParams = (modelEstimate: ModelEstimate, extra: object = {}) => ({
    source: "text",
    weight: 50,
    grams: 50,
    foodId: null,
    foodName: "Split mung beans",
    modelEstimate,
    ...extra,
  });
  const renderLookup = (modelEstimate: ModelEstimate, extra: object = {}) =>
    render(<ResultsScreen navigation={makeNavigation()} route={routeOf(lookupParams(modelEstimate, extra))} />);

  test("a fresh web answer: web wording, the form, the sources by title and Google's chip", async () => {
    const screen = await renderLookup(dry, { webSources, searchSuggestionHtml: CHIP });
    expect(await screen.findByText("Split mung beans")).toBeTruthy();
    expect(mockGetById).not.toHaveBeenCalled();
    expect(screen.getByText("AI estimate from web sources, not verified")).toBeTruthy();
    expect(
      screen.getByText("The AI found these numbers by searching the web. They are rough and have not been checked.")
    ).toBeTruthy();
    expect(screen.queryByText(/No dish in the table matched/)).toBeNull();
    expect(screen.getByTestId("results-form-line")).toHaveTextContent("Numbers are for the dry, uncooked food");
    expect(screen.getByTestId("results-web-sources")).toHaveTextContent("Sources: fdc.nal.usda.gov, ifct2017.com");
    expect(screen.queryByText(/https:/)).toBeNull();
    expect(screen.getByTestId("results-search-suggestion-web").props.source.html).toContain(CHIP);
    // Still an estimate everywhere: "≈" numbers, the estimate basis on the verdict.
    expect(screen.getByText("≈625")).toBeTruthy();
    expect(screen.getByTestId("results-potassium").props.accessibilityLabel).toMatch(/^Potassium, about 625 mg, /);
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/from the estimate/);
    await waitFor(() => expect(mockExplain).toHaveBeenCalled());
    expect(mockExplain.mock.calls[0][0]).toMatchObject({ numbersSource: "model", additive: "unknown" });
  });

  test("an answer from the model's memory says so; the cooked form is named", async () => {
    const cookedMemory: ModelEstimate = { ...dry, state: "cooked", basis: "memory" };
    const screen = await renderLookup(cookedMemory, { webSources: [] });
    expect(await screen.findByText("AI estimate, not verified")).toBeTruthy();
    expect(
      screen.getByText("These numbers are the AI’s own estimate, not from a web source. Treat them as rough.")
    ).toBeTruthy();
    expect(screen.queryByText("AI estimate from web sources, not verified")).toBeNull();
    expect(screen.getByTestId("results-form-line")).toHaveTextContent("Numbers are for the cooked food");
    expect(screen.queryByTestId("results-web-sources")).toBeNull();
    expect(screen.queryByTestId("results-search-suggestion")).toBeNull();
  });

  test("an as-eaten estimate says so; an estimate without a state claims nothing", async () => {
    const screen = await renderLookup({ ...dry, state: "as_eaten" }, { webSources, searchSuggestionHtml: CHIP });
    expect(await screen.findByText("AI estimate from web sources, not verified")).toBeTruthy();
    expect(screen.getByTestId("results-form-line")).toHaveTextContent("Numbers are for the food as eaten");
    expect(screen.getByTestId("results-web-sources")).toBeTruthy();
  });

  test.each([
    ["sources without a chip", { webSources }, true, false],
    ["a chip without sources", { searchSuggestionHtml: CHIP }, false, true],
    ["neither", {}, false, false],
  ] as const)(
    "shows the sources and the chip only when the params carry them (%s)",
    async (_case, extra, hasSources, hasChip) => {
      const screen = await renderLookup(dry, extra);
      expect(await screen.findByText("AI estimate from web sources, not verified")).toBeTruthy();
      expect(screen.queryByTestId("results-web-sources") !== null).toBe(hasSources);
      expect(screen.queryByTestId("results-search-suggestion") !== null).toBe(hasChip);
    }
  );

  test("Save keeps the form and the basis inside the stored estimate; the sources and the chip are not stored", async () => {
    const screen = await renderLookup(dry, { webSources, searchSuggestionHtml: CHIP });
    await screen.findByText("Split mung beans");
    await fireEvent.press(screen.getByTestId("results-save"));
    expect(await screen.findByText("Saved")).toBeTruthy();

    const saved = mockSaveSearch.mock.calls[0][0];
    expect(saved).toMatchObject({
      foodName: "Split mung beans",
      weight: 50,
      searchType: "text_search",
      analysis: { foodId: null, grams: 50, source: "text", modelEstimate: dry },
    });
    expect(saved.analysis.modelEstimate.state).toBe("dry");
    expect(saved.analysis.modelEstimate.basis).toBe("web");
    const stored = JSON.stringify(saved);
    expect(stored).not.toContain("fdc.nal.usda.gov");
    expect(stored).not.toContain("ifct2017.com");
    expect(stored).not.toContain("chip");
    expect(stored).not.toContain("webSources");
    expect(stored).not.toContain("searchSuggestionHtml");
  });

  test("the Gujarati name of a lookup result is saved with it and shown when the check is opened again", async () => {
    await i18n.changeLanguage("gu");
    const screen = await renderLookup(dry, { foodNameGu: "મગની દાળ", webSources, searchSuggestionHtml: CHIP });
    expect(await screen.findByText("મગની દાળ")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("results-save"));
    await waitFor(() => expect(mockSaveSearch).toHaveBeenCalledTimes(1));
    const saved = mockSaveSearch.mock.calls[0][0];
    // The English name stays the item's name; the Gujarati one travels inside the analysis.
    expect(saved.foodName).toBe("Split mung beans");
    expect(saved.analysis.dishNameGu).toBe("મગની દાળ");
    await screen.unmount();

    // Opened again from history: the stored name comes back, in Gujarati and in English.
    const item: SearchHistoryItem = {
      id: "h8",
      timestamp: 1_760_000_000_000,
      imageUri: "",
      weight: 50,
      foodName: saved.foodName,
      calories: 174,
      searchType: "text_search",
      nutritionData: {} as SearchHistoryItem["nutritionData"],
      analysis: saved.analysis,
    };
    const params = historyResultsParams(item);
    expect(params.foodNameGu).toBe("મગની દાળ");
    const reopened = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    expect(await reopened.findByText("મગની દાળ")).toBeTruthy();
    await reopened.unmount();

    await i18n.changeLanguage("en");
    const english = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    expect(await english.findByText("Split mung beans")).toBeTruthy();
    expect(english.queryByText("મગની દાળ")).toBeNull();
  });

  test("a history item opened later reads the same source and form, without sources or chip", async () => {
    const item: SearchHistoryItem = {
      id: "h7",
      timestamp: 1_760_000_000_000,
      imageUri: "",
      weight: 50,
      foodName: "Split mung beans",
      calories: 174,
      searchType: "text_search",
      nutritionData: {} as SearchHistoryItem["nutritionData"],
      analysis: { foodId: null, grams: 50, source: "text", dishNameGu: null, modelEstimate: dry, band: "high" },
    };
    const params = historyResultsParams(item);
    expect(params.webSources).toBeUndefined();
    expect(params.searchSuggestionHtml).toBeUndefined();

    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    expect(await screen.findByText("Split mung beans")).toBeTruthy();
    expect(screen.getByText("AI estimate from web sources, not verified")).toBeTruthy();
    expect(
      screen.getByText("The AI found these numbers by searching the web. They are rough and have not been checked.")
    ).toBeTruthy();
    expect(screen.getByTestId("results-form-line")).toHaveTextContent("Numbers are for the dry, uncooked food");
    expect(screen.queryByTestId("results-web-sources")).toBeNull();
    expect(screen.queryByTestId("results-search-suggestion")).toBeNull();
    expect(screen.getByText("≈625")).toBeTruthy();
    // Already saved.
    expect(screen.getByTestId("results-save").props.accessibilityState).toMatchObject({ disabled: true });
  });

  test("Gujarati: the web wording and the form line are translated", async () => {
    await i18n.changeLanguage("gu");
    const screen = await renderLookup(dry, { webSources });
    expect(await screen.findByText("વેબ સ્રોતો પરથી AI અંદાજ, ચકાસેલું નથી")).toBeTruthy();
    expect(screen.getByTestId("results-form-line")).toHaveTextContent("આંકડા સૂકા, કાચા ખોરાકના છે");
    expect(screen.getByTestId("results-web-sources")).toHaveTextContent("સ્રોતો: fdc.nal.usda.gov, ifct2017.com");
  });

  test("Gujarati: the name the AI gave is shown", async () => {
    await i18n.changeLanguage("gu");
    const screen = await renderLookup(dry, { foodNameGu: "મગની દાળ" });
    expect(await screen.findByText("મગની દાળ")).toBeTruthy();
  });

  test("Gujarati: without a Gujarati name from the AI the English name stays", async () => {
    await i18n.changeLanguage("gu");
    const screen = await renderLookup(dry, { foodNameGu: null });
    expect(await screen.findByText(dry.dishName)).toBeTruthy();
  });
});

describe("<ResultsScreen /> label with estimated values (D-060)", () => {
  const mixed: ModelEstimate = {
    ...estimate,
    dishName: "American slices",
    per100g: { ...estimate.per100g, phosphorus_mg: 820, magnesium_mg: 20, calcium_mg: 600 },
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
    ingredients: ["Milk, whey, salt, emulsifier: sodium phosphate"],
  };
  const params = {
    source: "barcode",
    weight: 19,
    grams: 19,
    foodId: null,
    modelEstimate: mixed,
    barcode: "0021000604113",
  };

  test("estimated values read ≈ with their source; label values stay plain; the verdict runs on the mixed set", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    expect(await screen.findByText("American slices")).toBeTruthy();
    expect(screen.getByText("From the label · 2 values estimated")).toBeTruthy();
    // 820 × 0.19 = 155.8 → ≈156 mg, medium: it sets the verdict.
    expect(screen.getByTestId("results-phosphorus").props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, AI estimate"
    );
    expect(screen.getByTestId("results-phosphorus-source").props.children).toBe("AI estimate");
    expect(screen.getByTestId("results-potassium").props.accessibilityLabel).toBe("Potassium, 19 mg, Low");
    expect(screen.queryByTestId("results-potassium-source")).toBeNull();
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/Medium/);
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/label and the estimated values/);
    // Phosphate additive + estimated phosphorus: phosphorus may be higher.
    expect(screen.getByTestId("results-additive-present")).toBeTruthy();
    expect(screen.getByTestId("results-phosphorus-higher")).toBeTruthy();
    // Only the estimated gauge is hatched.
    expect(await screen.findByTestId("gauge-phosphorus-portion-est")).toBeTruthy();
    expect(screen.getByTestId("gauge-potassium-portion")).toBeTruthy();

    // Full nutrition: magnesium (OFF estimate) is ≈, calcium (label) is not.
    await fireEvent.press(screen.getByTestId("results-full-toggle"));
    expect(screen.getByLabelText("Magnesium: ≈4 mg")).toBeTruthy();
    expect(screen.getByLabelText("Calcium: 114 mg")).toBeTruthy();
  });

  test("a rough guess (D-062) reads ≈ with 'Rough AI guess', fresh and when the saved check is reopened", async () => {
    const guessed: ModelEstimate = {
      ...mixed,
      per100gSources: { ...mixed.per100gSources, phosphorus_mg: "ai_guess" },
    };
    const screen = await render(
      <ResultsScreen navigation={makeNavigation()} route={routeOf({ ...params, modelEstimate: guessed })} />
    );
    expect((await screen.findByTestId("results-phosphorus")).props.accessibilityLabel).toBe(
      "Phosphorus, about 156 mg, Medium, Rough AI guess"
    );
    expect(screen.getByTestId("results-phosphorus-source").props.children).toBe("Rough AI guess");
    expect(await screen.findByTestId("gauge-phosphorus-portion-est")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("results-save"));
    expect(await screen.findByText("Saved")).toBeTruthy();
    const saved = mockSaveSearch.mock.calls[0][0];
    expect(saved.analysis.modelEstimate.per100gSources.phosphorus_mg).toBe("ai_guess");
  });

  test("a barcode estimate that searched the web (D-062): sources and Google's chip show; neither is saved", async () => {
    const web = { webSources: ["kraftheinz.com"], searchSuggestionHtml: '<div class="chip">kraft singles</div>' };
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf({ ...params, ...web })} />);
    expect(await screen.findByText("Sources: kraftheinz.com")).toBeTruthy();
    expect(screen.getByTestId("results-search-suggestion")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("results-save"));
    expect(await screen.findByText("Saved")).toBeTruthy();
    const saved = JSON.stringify(mockSaveSearch.mock.calls[0][0]);
    expect(saved).not.toContain("kraftheinz.com");
    expect(saved).not.toContain("chip");
  });

  test("PRAL reads ≈ (spoken 'about') when any of its inputs is estimated", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    const value = await screen.findByTestId("results-pral");
    expect(value.props.children).toBe("Acid-forming · ≈4.3 mEq");
    expect(screen.getByLabelText("Acid load (PRAL): Acid-forming, about 4.3 mEq")).toBeTruthy();
    expect(
      screen.getByText("Phosphorus may be higher: this estimate may not include the phosphate additives on the label.")
    ).toBeTruthy();
  });

  test("PRAL reads ≈ when only magnesium (not a headline value) is estimated", async () => {
    const onlyMagnesium: ModelEstimate = {
      ...mixed,
      per100gSources: { ...mixed.per100gSources, phosphorus_mg: "label" },
    };
    const screen = await render(
      <ResultsScreen navigation={makeNavigation()} route={routeOf({ ...params, modelEstimate: onlyMagnesium })} />
    );
    expect((await screen.findByTestId("results-pral")).props.children).toMatch(/≈/);
    expect(screen.getByTestId("results-phosphorus").props.accessibilityLabel).toBe("Phosphorus, 156 mg, Medium");
  });

  test("PRAL stays exact when every input is printed on the label", async () => {
    const exact: ModelEstimate = {
      ...mixed,
      per100gSources: { ...mixed.per100gSources, phosphorus_mg: "label", magnesium_mg: "label" },
    };
    const screen = await render(
      <ResultsScreen navigation={makeNavigation()} route={routeOf({ ...params, modelEstimate: exact })} />
    );
    expect((await screen.findByTestId("results-pral")).props.children).not.toMatch(/≈/);
    expect(screen.queryByTestId("results-phosphorus-higher")).toBeNull();
  });

  test("the explanation is told which values are estimates", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    expect(await screen.findByText("American slices")).toBeTruthy();
    await waitFor(() => expect(mockExplain).toHaveBeenCalled());
    expect(mockExplain.mock.calls[0][0]).toMatchObject({
      numbersSource: "label",
      estimatedKeys: ["phosphorus_mg", "magnesium_mg"],
    });
  });

  test("the history item keeps the per-value sources", async () => {
    const screen = await render(<ResultsScreen navigation={makeNavigation()} route={routeOf(params)} />);
    await fireEvent.press(await screen.findByTestId("results-save"));
    await waitFor(() => expect(mockSaveSearch).toHaveBeenCalled());
    expect(mockSaveSearch.mock.calls[0][0].analysis.modelEstimate.per100gSources).toEqual(mixed.per100gSources);
  });
});

describe("<ResultsScreen /> states", () => {
  test("a failed table read shows Try again and Back", async () => {
    mockGetById.mockRejectedValueOnce(new Error("disk"));
    const navigation = makeNavigation();
    const screen = await render(<ResultsScreen navigation={navigation} route={routeOf(v2Params)} />);
    expect(await screen.findByText("The numbers for this dish didn’t load; please try again.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Chapati")).toBeTruthy();
    expect(mockGetById).toHaveBeenCalledTimes(2);
  });

  test("a dish no longer in the table offers Back only", async () => {
    mockGetById.mockResolvedValue(null);
    const navigation = makeNavigation();
    const screen = await render(<ResultsScreen navigation={navigation} route={routeOf(v2Params)} />);
    expect(await screen.findByText("This dish is no longer in the food table.")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
    // Header pill and the error state's own Back button.
    expect(screen.getAllByLabelText("Back")).toHaveLength(2);
    await fireEvent.press(screen.getAllByLabelText("Back")[1]);
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("params without numbers or a dish cannot be opened", async () => {
    const screen = await render(
      <ResultsScreen navigation={makeNavigation()} route={routeOf({ source: "camera", weight: 100 })} />
    );
    expect(screen.getByText("This check can’t be opened any more. Check the dish again.")).toBeTruthy();
  });
});

describe("<ResultsScreen /> legacy history items", () => {
  const legacy = {
    food: "Old dal",
    calories: 180,
    macros: { protein: 9, carbs: 20, fat: 4, fiber: 3, sugar: 1 },
    vitamins: {},
    minerals: { potassium: 420, phosphorus: 150, sodium: 300, calcium: 30 },
    renalDiet: { overallSafetyFlag: "safe", potassiumLevel: "low" },
  } as unknown as NutritionData;

  test("are recomputed by the same verdict functions, flagged as an earlier AI analysis, already saved", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({ source: "history", weight: 200, nutritionData: legacy, foodName: "Old dal", historyId: "h9" })}
      />
    );
    expect(await screen.findByText("Old dal")).toBeTruthy();
    expect(screen.getByText("Earlier AI analysis, not verified")).toBeTruthy();
    // The stored "safe" flag is ignored: 420 mg potassium is high → Avoid.
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/Avoid/);
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(mockGetById).not.toHaveBeenCalled();
  });

  test("an old item with backfilled zero minerals reads Not available, never Low or 0 mg", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({
          source: "history",
          weight: 100,
          nutritionData: {
            food: "Old poha",
            calories: 180,
            macros: { protein: 4, carbs: 30, fat: 5, fiber: 2, sugar: 1 },
            vitamins: { vitaminC: 0 },
            minerals: { potassium: 0, phosphorus: 0, sodium: 0, calcium: 0, iron: 0 },
            renalDiet: { suitableForKidneyDisease: false, primaryConcerns: [], warnings: [] },
          } as unknown as NutritionData,
          historyId: "h3",
        })}
      />
    );
    expect(await screen.findByText("Old poha")).toBeTruthy();
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Not available/);
    expect(screen.getByLabelText(/^Potassium\. Not available/)).toBeTruthy();
    expect(screen.getByLabelText(/^Sodium\. Not available/)).toBeTruthy();
    expect(screen.queryByText("Low")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.queryByText(/^0 mg$/)).toBeNull();
  });

  test("a placeholder item from an older build ('caution', levels low, migration marker) reads Not available", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({
          source: "history",
          weight: 150,
          nutritionData: {
            food: "Old khichdi",
            calories: 210,
            weight: 150,
            macros: { protein: 6, carbs: 30, fat: 5, fiber: 2, sugar: 1 },
            vitamins: { vitaminA: 0, vitaminC: 0, folate: 0 },
            minerals: {
              calcium: 0,
              iron: 0,
              magnesium: 0,
              phosphorus: 0,
              potassium: 0,
              sodium: 0,
              zinc: 0,
              selenium: 0,
            },
            renalDiet: {
              suitableForKidneyDisease: true,
              overallSafetyFlag: "caution",
              primaryConcerns: [],
              potassiumLevel: "low",
              phosphorusLevel: "low",
              sodiumLevel: "low",
              proteinLevel: "moderate",
              recommendation: "Migrated from older data format - detailed information may be limited",
              warnings: [],
              modifications: "",
            },
          } as unknown as NutritionData,
          foodName: "Old khichdi",
          historyId: "h4",
        })}
      />
    );
    expect(await screen.findByText("Old khichdi")).toBeTruthy();
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Not available/);
    expect(screen.getByLabelText(/^Potassium\. Not available/)).toBeTruthy();
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.queryByText("Low")).toBeNull();
    expect(screen.queryByText(/^0 mg$/)).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
    await fireEvent.press(screen.getByTestId("results-full-toggle"));
    expect(screen.getByLabelText("Calcium: Not available")).toBeTruthy();
  });

  test("a legacy item without minerals is unknown, not safe", async () => {
    const screen = await render(
      <ResultsScreen
        navigation={makeNavigation()}
        route={routeOf({
          source: "history",
          weight: 100,
          nutritionData: { food: "Mystery", calories: 100, macros: {} } as unknown as NutritionData,
          historyId: "h1",
        })}
      />
    );
    expect(await screen.findByText("Mystery")).toBeTruthy();
    expect(screen.getByTestId("results-verdict").props.accessibilityLabel).toMatch(/^Verdict\. Not available/);
    expect(screen.queryByText("Safe")).toBeNull();
  });
});
