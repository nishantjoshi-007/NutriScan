import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import HomeScreen from "../HomeScreen";
import type { SearchHistoryItem } from "../../types/searchHistory";

let mockOnline = true;
const mockPeople = {
  getActivePerson: jest.fn(),
  listPeople: jest.fn(),
  usualDayTotals: jest.fn(),
  getLimits: jest.fn(),
  listUsualDay: jest.fn(),
  createPerson: jest.fn(),
};
const mockHistory = jest.fn();

jest.mock("../../services/peopleService", () => ({
  __esModule: true,
  default: {
    getActivePerson: (...a: unknown[]) => mockPeople.getActivePerson(...a),
    listPeople: (...a: unknown[]) => mockPeople.listPeople(...a),
    usualDayTotals: (...a: unknown[]) => mockPeople.usualDayTotals(...a),
    getLimits: (...a: unknown[]) => mockPeople.getLimits(...a),
    listUsualDay: (...a: unknown[]) => mockPeople.listUsualDay(...a),
    createPerson: (...a: unknown[]) => mockPeople.createPerson(...a),
  },
}));
jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: {
    getSearchHistory: (...a: unknown[]) => mockHistory(...a),
    formatTimestamp: () => "12:40",
  },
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
jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    ReactModule.useEffect(() => cb(), [cb]);
  },
}));

const mummy = { id: "p1", name: "Mummy", createdAt: "2026-10-01T00:00:00Z" };
const limits = { calories: 2000, potassium: 2000, phosphorus: 800, sodium: 2000, protein: 40 };
const totals = { calories: 1500, potassium_mg: 1420, phosphorus_mg: 610, sodium_mg: 1560, protein_g: 34 };
const unknownTotals = { calories: null, potassium_mg: null, phosphorus_mg: null, sodium_mg: null, protein_g: null };

const newItem = {
  id: "h1",
  timestamp: 2,
  imageUri: "file:///p.jpg",
  weight: 80,
  foodName: "Chapati",
  calories: 240,
  nutritionData: {},
  analysis: { foodId: "fndds:chapati", grams: 80, source: "camera", dishNameGu: "રોટલી", band: "medium" },
} as unknown as SearchHistoryItem;

// An older item: the analysis lives in nutritionData only, and its renalDiet is missing.
const legacyItem = {
  id: "h2",
  timestamp: 1,
  imageUri: "",
  weight: 100,
  foodName: "Mystery Curry",
  calories: 250,
  nutritionData: { macros: { protein: 1 }, vitamins: {}, minerals: {} },
} as unknown as SearchHistoryItem;

function makeNavigation() {
  return { navigate: jest.fn() } as any;
}
const route = { key: "h", name: "Home", params: undefined } as any;

beforeEach(async () => {
  mockOnline = true;
  mockPeople.getActivePerson.mockReset().mockResolvedValue(mummy);
  mockPeople.listPeople.mockReset().mockResolvedValue([]);
  mockPeople.usualDayTotals.mockReset().mockResolvedValue(totals);
  mockPeople.getLimits.mockReset().mockResolvedValue(limits);
  mockPeople.listUsualDay.mockReset().mockResolvedValue([{ id: "i1" }]);
  mockPeople.createPerson.mockReset().mockResolvedValue(mummy);
  mockHistory.mockReset().mockResolvedValue([newItem, legacyItem]);
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<HomeScreen /> usual day", () => {
  test("shows the active person's usual day as four gauges with what is left", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    expect(await screen.findByText("Mummy’s usual day")).toBeTruthy();
    expect(screen.getByLabelText("Potassium 1,420 of 2,000 mg")).toBeTruthy();
    expect(screen.getByLabelText("Phosphorus 610 of 800 mg")).toBeTruthy();
    expect(screen.getByLabelText("Sodium 1,560 of 2,000 mg")).toBeTruthy();
    expect(screen.getByLabelText("Protein 34 of 40 g")).toBeTruthy();
    expect(screen.getByText("580 left")).toBeTruthy();
    // Theme is changed in Settings only; Home keeps the language toggle.
    expect(screen.queryByTestId("theme-toggle")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Change person. Now: Mummy"));
    expect(navigation.navigate).toHaveBeenCalledWith("PersonSwitcher");
    await fireEvent.press(screen.getByText("Edit"));
    expect(navigation.navigate).toHaveBeenCalledWith("UsualDay", { personId: "p1" });
  });

  test("an empty usual day is 'Not set', never zero, with a set-up action", async () => {
    mockPeople.listUsualDay.mockResolvedValue([]);
    mockPeople.usualDayTotals.mockResolvedValue(unknownTotals);
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    expect(await screen.findByText(/Not set yet\. Add what Mummy eats/)).toBeTruthy();
    expect(screen.getAllByText("Not set")).toHaveLength(4);
    expect(screen.getByLabelText("Potassium: Not set")).toBeTruthy();
    expect(screen.queryByText(/left$/)).toBeNull();
    await fireEvent.press(screen.getByText("Set up usual day"));
    expect(navigation.navigate).toHaveBeenCalledWith("UsualDay", { personId: "p1" });
  });

  test("first run: no person yet, create one inline", async () => {
    mockPeople.getActivePerson.mockResolvedValueOnce(null);
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    expect(await screen.findByText("Who is NutriScan for?")).toBeTruthy();
    expect(screen.getByTestId("home-first-run")).toBeTruthy();
    expect(mockPeople.listPeople).toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("home-add-person"));
    expect(screen.getByText("Enter a name.")).toBeTruthy();
    expect(mockPeople.createPerson).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText("Name"), " Mummy ");
    await fireEvent.press(screen.getByTestId("home-add-person"));
    expect(mockPeople.createPerson).toHaveBeenCalledWith("Mummy");
    expect(await screen.findByText("Mummy’s usual day")).toBeTruthy();
  });

  test("people exist but none is active: opens the switcher once, never the first-run form", async () => {
    mockPeople.getActivePerson.mockResolvedValue(null);
    mockPeople.listPeople.mockResolvedValue([mummy]);
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);

    expect(await screen.findByTestId("home-choose-person")).toBeTruthy();
    expect(screen.queryByTestId("home-first-run")).toBeNull();
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(navigation.navigate).toHaveBeenCalledWith("PersonSwitcher");
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
    expect(mockPeople.createPerson).not.toHaveBeenCalled();

    // Closed without a choice: the card offers the switcher again.
    await fireEvent.press(screen.getByText("Choose a person"));
    expect(navigation.navigate).toHaveBeenCalledTimes(2);
    expect(navigation.navigate).toHaveBeenLastCalledWith("PersonSwitcher");
  });

  test("a failed read is an error with Try again, not an empty day", async () => {
    mockPeople.getActivePerson.mockRejectedValueOnce(new Error("db"));
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("Couldn’t load the usual day.")).toBeTruthy();
    await fireEvent.press(screen.getAllByText("Try again")[0]);
    expect(await screen.findByText("Mummy’s usual day")).toBeTruthy();
  });

  test("loading shows skeletons for the gauges and the list", async () => {
    mockPeople.getActivePerson.mockReturnValue(new Promise(() => {}));
    mockHistory.mockReturnValue(new Promise(() => {}));
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByLabelText("Loading the usual day")).toBeTruthy();
    expect(screen.getByLabelText("Loading your history...")).toBeTruthy();
  });
});

describe("<HomeScreen /> recent checks", () => {
  test("rows show the dish, grams, the verdict word and time; a legacy item without data is unknown", async () => {
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("Chapati")).toBeTruthy();
    expect(screen.getByLabelText("Chapati, 80 g, Caution, 12:40")).toBeTruthy();
    expect(screen.getByLabelText("Mystery Curry, 100 g, Not available, 12:40")).toBeTruthy();
    expect(screen.queryByText("Safe")).toBeNull();
  });

  test("an old summary-only item with backfilled zero minerals is unknown, never Low", async () => {
    const backfilled = {
      ...legacyItem,
      id: "h3",
      foodName: "Old poha",
      summary: { macros: { protein: 1 }, vitamins: [], minerals: [], warnings: [], tips: [] },
      nutritionData: {
        macros: { protein: 1 },
        vitamins: { vitaminC: 0 },
        minerals: { potassium: 0, phosphorus: 0, sodium: 0, calcium: 0 },
        renalDiet: { suitableForKidneyDisease: false, primaryConcerns: [], warnings: [] },
      },
    } as unknown as SearchHistoryItem;
    mockHistory.mockResolvedValue([backfilled]);
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByLabelText("Old poha, 100 g, Not available, 12:40")).toBeTruthy();
    expect(screen.getByTestId("recent-band-unknown")).toBeTruthy();
    expect(screen.queryByTestId("recent-band-low")).toBeNull();
    expect(screen.queryByText("Low")).toBeNull();
    expect(screen.queryByText("Safe")).toBeNull();
  });

  test("a placeholder item from an older build ('caution', levels low, migration marker) reads Not available", async () => {
    const placeholder = {
      ...legacyItem,
      id: "h4",
      foodName: "Old khichdi",
      weight: 150,
      summary: { macros: { protein: 1 }, vitamins: [], minerals: [], warnings: [], tips: [] },
      nutritionData: {
        macros: { protein: 1 },
        vitamins: { vitaminA: 0, vitaminC: 0, folate: 0 },
        minerals: { calcium: 0, iron: 0, magnesium: 0, phosphorus: 0, potassium: 0, sodium: 0, zinc: 0, selenium: 0 },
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
      },
    } as unknown as SearchHistoryItem;
    mockHistory.mockResolvedValue([placeholder]);
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByLabelText("Old khichdi, 150 g, Not available, 12:40")).toBeTruthy();
    expect(screen.getByTestId("recent-band-unknown")).toBeTruthy();
    expect(screen.getByText("Not available")).toBeTruthy();
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.queryByText("Caution")).toBeNull();
  });

  test("a new item opens Results with the stored analysis to recompute", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByText("Chapati"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", {
      source: "camera",
      weight: 80,
      grams: 80,
      foodId: "fndds:chapati",
      modelEstimate: undefined,
      barcode: undefined,
      photoUri: "file:///p.jpg",
      foodName: "Chapati",
      historyId: "h1",
    });
  });

  test("an older item opens Results with its stored nutrition data", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByText("Mystery Curry"));
    const [name, params] = navigation.navigate.mock.calls[0];
    expect(name).toBe("Results");
    expect(params).toMatchObject({ source: "history", weight: 100, foodName: "Mystery Curry", historyId: "h2" });
    expect(params.nutritionData).toMatchObject({ food: "Mystery Curry", calories: 250 });
  });

  test("no checks yet: one sentence pointing at the dock", async () => {
    mockHistory.mockResolvedValue([]);
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText(/No checks yet/)).toBeTruthy();
  });

  test("history that fails to load is an error with Try again", async () => {
    mockHistory.mockRejectedValueOnce(new Error("storage"));
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("Couldn’t load your recent checks.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Chapati")).toBeTruthy();
  });
});

describe("<HomeScreen /> dock and tiles", () => {
  test("dock and tiles go to their screens", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await screen.findByText("Chapati");
    await fireEvent.press(screen.getByTestId("dock-shutter"));
    await fireEvent.press(screen.getByTestId("dock-type"));
    await fireEvent.press(screen.getByTestId("dock-barcode"));
    await fireEvent.press(screen.getByTestId("tile-recipes"));
    await fireEvent.press(screen.getByTestId("tile-reminders"));
    await fireEvent.press(screen.getByTestId("tile-settings"));
    expect(navigation.navigate.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      "Camera",
      "TextSearch",
      "Barcode",
      "RecipeSearch",
      "Reminders",
      "Settings",
    ]);
    expect(screen.getByLabelText("Take a photo")).toBeTruthy();
    expect(screen.getByLabelText("Check a food")).toBeTruthy();
  });

  test("offline: the shutter is off with a note; typing and history still work", async () => {
    mockOnline = false;
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    expect(await screen.findByText("Chapati")).toBeTruthy();
    expect(screen.getByTestId("offline-banner")).toBeTruthy();
    expect(screen.getByText("Photo checks need a connection. Typing a dish still searches the table.")).toBeTruthy();
    expect(screen.getByTestId("dock-shutter").props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId("dock-type"));
    expect(navigation.navigate).toHaveBeenCalledWith("TextSearch");
  });
});

describe("<HomeScreen /> History tile", () => {
  test("a wide History tile under Recent checks with the count opens History", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HomeScreen navigation={navigation} route={route} />);
    await screen.findByText("Chapati");
    const tile = screen.getByTestId("tile-history");
    expect(tile.props.accessibilityLabel).toBe("History. All 2 checks. Search, or look by day or by dish.");
    await fireEvent.press(tile);
    expect(navigation.navigate).toHaveBeenCalledWith("History");
  });

  test("one check reads in the singular", async () => {
    mockHistory.mockResolvedValue([newItem]);
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("1 check. Search, or look by day or by dish.")).toBeTruthy();
  });

  test("no checks: no tile (the empty state already says so)", async () => {
    mockHistory.mockResolvedValue([]);
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    await screen.findByText(/No checks yet/);
    expect(screen.queryByTestId("tile-history")).toBeNull();
  });

  test("a failed read: no tile", async () => {
    mockHistory.mockRejectedValueOnce(new Error("storage"));
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    await screen.findByText("Couldn’t load your recent checks.");
    expect(screen.queryByTestId("tile-history")).toBeNull();
  });

  test("still loading: no tile", async () => {
    mockHistory.mockReturnValue(new Promise(() => {}));
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    await screen.findByText("Mummy’s usual day");
    expect(screen.queryByTestId("tile-history")).toBeNull();
  });

  test("Gujarati tile", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("ઇતિહાસ")).toBeTruthy();
    expect(screen.getByText("બધી 2 તપાસ. શોધો, કે દિવસ કે વાનગી પ્રમાણે જુઓ.")).toBeTruthy();
  });
});

describe("<HomeScreen /> Gujarati", () => {
  test("Gujarati labels and the table's Gujarati dish name", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("Mummyનો સામાન્ય દિવસ")).toBeTruthy();
    expect(screen.getByText("તાજેતરની તપાસ")).toBeTruthy();
    expect(screen.getByText("રોટલી")).toBeTruthy();
    expect(screen.getByText("ફોટો લો")).toBeTruthy();
  });
});

test("no hardcoded person name or greeting", async () => {
  mockPeople.getActivePerson.mockResolvedValue({ ...mummy, name: "Ba" });
  const screen = await render(<HomeScreen navigation={makeNavigation()} route={route} />);
  await waitFor(() => expect(screen.getByText("Ba’s usual day")).toBeTruthy());
  expect(screen.queryByText(/Mummy|Nishant/)).toBeNull();
});
