import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import UsualDayScreen, { parseGrams } from "../UsualDayScreen";
import type { Food } from "../../services/foodTableService";
import type { Person, UsualDayItem } from "../../services/peopleService";
import { CKD_DAILY_LIMITS } from "../../constants/ckdLimits";
import type { DayAmounts } from "../../utils/verdict";

const mockPeople: Record<string, jest.Mock> = {};
const mockFoods: Record<string, jest.Mock> = {};

jest.mock("../../services/peopleService", () => {
  const names = [
    "getActivePerson",
    "getPerson",
    "listUsualDay",
    "getLimits",
    "usualDayTotals",
    "addUsualDayItem",
    "updateUsualDayItem",
    "removeUsualDayItem",
  ];
  const service: Record<string, unknown> = {};
  for (const n of names) service[n] = (...args: unknown[]) => mockPeople[n](...args);
  return { __esModule: true, PERSON_NAME_MAX_LENGTH: 60, default: service };
});

jest.mock("../../services/foodTableService", () => {
  const { scaleNutrients } = jest.requireActual("../../utils/verdict");
  const service = {
    search: (...args: unknown[]) => mockFoods.search(...args),
    getById: (...args: unknown[]) => mockFoods.getById(...args),
    scale: (food: { per100g: Record<string, number | null> }, grams: number) => ({
      food,
      grams,
      nutrients: scaleNutrients(food.per100g, grams),
    }),
  };
  return {
    __esModule: true,
    default: service,
    dayAmountsOf: (n: Record<string, number | null>) => ({
      calories: n.kcal,
      potassium_mg: n.potassium_mg,
      phosphorus_mg: n.phosphorus_mg,
      sodium_mg: n.sodium_mg,
      protein_g: n.protein_g,
    }),
  };
});

jest.mock("@react-navigation/native", () => {
  const ReactActual = jest.requireActual("react");
  return {
    useFocusEffect: (cb: () => void | (() => void)) => ReactActual.useEffect(() => cb(), [cb]),
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
}));

const { NUTRIENT_KEYS } = jest.requireActual("../../services/db/foodSchema");

function makeFood(
  id: string,
  nameEn: string,
  nameGu: string | null,
  per100: Record<string, number | null>,
  portions: Food["portions"] = [],
  dataQuality: Food["dataQuality"] = "reference"
): Food {
  const per100g = Object.fromEntries(NUTRIENT_KEYS.map((k: string) => [k, per100[k] ?? null]));
  return {
    id,
    nameEn,
    nameGu,
    source: dataQuality === "uncurated" ? "indb" : dataQuality === "household" ? "household" : "fndds",
    sourceId: id,
    licence: "CC0-1.0",
    category: null,
    dataQuality,
    per100g: per100g as Food["per100g"],
    portions,
  };
}

const mummy: Person = { id: "p1", name: "Mummy", createdAt: "2026-10-01T00:00:00.000Z" };
const dal = makeFood(
  "f-dal",
  "Toor dal",
  "તુવેર દાળ",
  { potassium_mg: 200, phosphorus_mg: 100, sodium_mg: 300, protein_g: 6, kcal: 120 },
  [{ labelEn: "1 small katori", labelGu: "1 નાની વાટકી", grams: 115 }],
  "uncurated"
);
const rice = makeFood("f-rice", "Rice", "ભાત", {
  potassium_mg: 40,
  phosphorus_mg: 40,
  sodium_mg: null,
  protein_g: 2.7,
  kcal: 130,
});
const items: UsualDayItem[] = [
  { id: "i1", personId: "p1", foodId: "f-dal", grams: 115, label: null, sort: 0 },
  { id: "i2", personId: "p1", foodId: "f-rice", grams: 150, label: "Lunch", sort: 1 },
];
const totals: DayAmounts = {
  calories: 333,
  potassium_mg: 290,
  phosphorus_mg: 175,
  sodium_mg: null,
  protein_g: 10.9,
};
const EMPTY: DayAmounts = { calories: null, potassium_mg: null, phosphorus_mg: null, sodium_mg: null, protein_g: null };
const foods: Record<string, Food> = { "f-dal": dal, "f-rice": rice };

function setUp(opts: { person?: Person | null; items?: UsualDayItem[]; totals?: DayAmounts } = {}) {
  const person = opts.person === undefined ? mummy : opts.person;
  mockPeople.getActivePerson = jest.fn(() => Promise.resolve(person));
  mockPeople.getPerson = jest.fn((id: string) => Promise.resolve(id === mummy.id ? mummy : null));
  mockPeople.listUsualDay = jest.fn(() => Promise.resolve(opts.items ?? items));
  mockPeople.getLimits = jest.fn(() => Promise.resolve({ ...CKD_DAILY_LIMITS }));
  mockPeople.usualDayTotals = jest.fn(() => Promise.resolve(opts.totals ?? totals));
  mockPeople.addUsualDayItem = jest.fn(() => Promise.resolve({}));
  mockPeople.updateUsualDayItem = jest.fn(() => Promise.resolve({}));
  mockPeople.removeUsualDayItem = jest.fn(() => Promise.resolve());
  mockFoods.getById = jest.fn((id: string) => Promise.resolve(foods[id] ?? null));
  mockFoods.search = jest.fn(() => Promise.resolve([]));
}

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn() } as any;
}
const route = (params?: { personId?: string }) => ({ key: "u", name: "UsualDay", params }) as any;

beforeEach(async () => {
  setUp();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("parseGrams", () => {
  test("accepts 1 to 2000 g, with a comma or a point", () => {
    expect(parseGrams("115")).toBe(115);
    expect(parseGrams("12,5")).toBe(12.5);
    expect(parseGrams("0")).toBeNull();
    expect(parseGrams("2001")).toBeNull();
    expect(parseGrams("")).toBeNull();
    expect(parseGrams("abc")).toBeNull();
  });
});

describe("<UsualDayScreen />", () => {
  test("shows a skeleton with a way back while loading", async () => {
    mockPeople.getActivePerson = jest.fn(() => new Promise(() => {}));
    const navigation = makeNavigation();
    const screen = await render(<UsualDayScreen navigation={navigation} route={route()} />);
    expect(screen.getByTestId("usual-day-loading")).toBeTruthy();
    expect(screen.getAllByLabelText("Loading the usual day").length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("lists the usual day with per-item K, P, Na and protein, the totals as gauges and the limits", async () => {
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    expect(await screen.findByText("Mummy’s usual day")).toBeTruthy();
    expect(screen.getByText("Toor dal")).toBeTruthy();
    expect(screen.getByText("115 g")).toBeTruthy();
    expect(screen.getByText("K 230 mg · P 115 mg · Na 345 mg · Protein 6.9 g")).toBeTruthy();
    // Rice has no sodium value: it says so, never 0.
    expect(screen.getByText("Lunch (150 g)")).toBeTruthy();
    expect(screen.getByText("K 60 mg · P 60 mg · Na Not available · Protein 4.1 g")).toBeTruthy();

    expect(screen.getByLabelText("Potassium 290 of 2,000 mg")).toBeTruthy();
    expect(screen.getByLabelText("Protein 10.9 of 40 g")).toBeTruthy();
    // A missing sodium total is unknown, not zero.
    expect(screen.getByLabelText("Sodium: Not set")).toBeTruthy();
    expect(screen.getByText("1,710 left")).toBeTruthy();

    expect(screen.getByText("From your nephrologist · ask before changing")).toBeTruthy();
    expect(screen.getByText("800 mg")).toBeTruthy();
    expect(screen.getByLabelText("Change person. Now: Mummy")).toBeTruthy();
    expect(screen.getByLabelText("Remove Toor dal")).toBeTruthy();
    expect(screen.getByLabelText("Change how much Toor dal. Now 115 g")).toBeTruthy();
  });

  test("an empty usual day shows the empty state and unknown gauges, never zero", async () => {
    setUp({ items: [], totals: EMPTY });
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    expect(
      await screen.findByText("No meals yet. Add what Mummy eats on a normal day, one meal at a time.")
    ).toBeTruthy();
    for (const name of ["Potassium", "Phosphorus", "Sodium", "Protein"]) {
      expect(screen.getByLabelText(`${name}: Not set`)).toBeTruthy();
    }
    expect(screen.getAllByText("Not set")).toHaveLength(4);
    expect(screen.queryByText(/left$/)).toBeNull();
  });

  test("search, pick a portion and add a food", async () => {
    setUp({ items: [], totals: EMPTY });
    mockFoods.search = jest.fn(() =>
      Promise.resolve([
        {
          id: "f-dal",
          nameEn: "Toor dal",
          nameGu: "તુવેર દાળ",
          source: "indb",
          dataQuality: "uncurated",
          matchedAlias: "dal",
          matchKind: "prefix",
          score: 0.9,
        },
      ])
    );
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    await fireEvent.press(await screen.findByText("Add a meal"));
    await fireEvent.changeText(screen.getByLabelText("Find a food"), "dal");

    const candidate = await screen.findByTestId("usual-candidate-f-dal");
    expect(mockFoods.search).toHaveBeenCalledTimes(1);
    expect(mockFoods.search).toHaveBeenCalledWith("dal", { lang: "en", limit: 20 });
    expect(screen.getByText("Indian databank, not checked against a second source")).toBeTruthy();

    await fireEvent.press(candidate);
    expect(await screen.findByText("1 small katori (115 g)")).toBeTruthy();
    expect(screen.getByLabelText("How much, in grams").props.value).toBe("115");

    await fireEvent.changeText(screen.getByLabelText("How much, in grams"), "80");
    await fireEvent.press(screen.getByText("1 small katori (115 g)"));
    setUp({ items: [items[0]], totals });
    mockFoods.search = jest.fn(() => Promise.resolve([]));
    await fireEvent.press(screen.getByText("Add to the usual day"));

    await waitFor(() => expect(mockPeople.addUsualDayItem).toHaveBeenCalledWith("p1", { foodId: "f-dal", grams: 115 }));
    expect(await screen.findByText("Toor dal is on the usual day now.")).toBeTruthy();
    expect(screen.getByLabelText("Potassium 290 of 2,000 mg")).toBeTruthy();
  });

  test("rejects grams outside 1 to 2000 without saving", async () => {
    setUp({ items: [], totals: EMPTY });
    mockFoods.search = jest.fn(() =>
      Promise.resolve([
        {
          id: "f-rice",
          nameEn: "Rice",
          nameGu: "ભાત",
          source: "fndds",
          dataQuality: "reference",
          matchedAlias: "rice",
          matchKind: "exact",
          score: 1,
        },
      ])
    );
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    await fireEvent.press(await screen.findByText("Add a meal"));
    await fireEvent.changeText(screen.getByLabelText("Find a food"), "rice");
    await fireEvent.press(await screen.findByTestId("usual-candidate-f-rice"));
    expect(await screen.findByText("Checked numbers, USDA")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("How much, in grams"), "0");
    await fireEvent.press(screen.getByText("Add to the usual day"));
    expect(screen.getByText("Enter grams from 1 to 2,000.")).toBeTruthy();
    expect(mockPeople.addUsualDayItem).not.toHaveBeenCalled();
  });

  test("says when nothing matches and offers a retry when search fails", async () => {
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    await fireEvent.press(await screen.findByText("Add a meal"));
    await fireEvent.changeText(screen.getByLabelText("Find a food"), "pizza");
    expect(await screen.findByText("Nothing in the food table matches “pizza”.")).toBeTruthy();

    mockFoods.search = jest.fn(() => Promise.reject(new Error("db")));
    await fireEvent.changeText(screen.getByLabelText("Find a food"), "pizz");
    expect(await screen.findByText("Couldn’t search the food table.")).toBeTruthy();
    mockFoods.search = jest.fn(() => Promise.resolve([]));
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Nothing in the food table matches “pizz”.")).toBeTruthy();
  });

  test("changes the grams of an item", async () => {
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    await fireEvent.press(await screen.findByLabelText("Change how much Toor dal. Now 115 g"));
    const field = screen.getByTestId("usual-item-i1-editor-grams");
    expect(field.props.value).toBe("115");
    await fireEvent.changeText(field, "150");
    await fireEvent.press(screen.getByText("Save"));
    await waitFor(() => expect(mockPeople.updateUsualDayItem).toHaveBeenCalledWith("i1", { grams: 150 }));
    await waitFor(() => expect(screen.queryByTestId("usual-item-i1-editor")).toBeNull());
  });

  test("removes an item only after the confirmation", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    await fireEvent.press(await screen.findByLabelText("Remove Toor dal"));
    expect(alert).toHaveBeenCalledWith("Remove Toor dal?", "It comes off Mummy’s usual day.", expect.any(Array));
    expect(mockPeople.removeUsualDayItem).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2] as { text: string; style?: string; onPress?: () => Promise<void> }[];
    const destructive = buttons.find((b) => b.style === "destructive")!;
    expect(destructive.text).toBe("Remove");
    await act(async () => {
      await destructive.onPress?.();
    });
    expect(mockPeople.removeUsualDayItem).toHaveBeenCalledWith("i1");
  });

  test("a load failure shows the error with Try again and Back", async () => {
    mockPeople.getActivePerson = jest.fn(() => Promise.reject(new Error("disk")));
    const navigation = makeNavigation();
    const screen = await render(<UsualDayScreen navigation={navigation} route={route()} />);
    expect(await screen.findByText("Couldn’t load the usual day.")).toBeTruthy();
    mockPeople.getActivePerson = jest.fn(() => Promise.resolve(mummy));
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Mummy’s usual day")).toBeTruthy();
  });

  test("with nobody chosen it sends you to the person switcher", async () => {
    setUp({ person: null });
    const navigation = makeNavigation();
    const screen = await render(<UsualDayScreen navigation={navigation} route={route()} />);
    await fireEvent.press(await screen.findByText("Choose or add a person"));
    expect(navigation.navigate).toHaveBeenCalledWith("PersonSwitcher");
  });

  test("opens the person named in the route and drops it when switching", async () => {
    const navigation = makeNavigation();
    const screen = await render(<UsualDayScreen navigation={navigation} route={route({ personId: "p1" })} />);
    await fireEvent.press(await screen.findByLabelText("Change person. Now: Mummy"));
    expect(mockPeople.getPerson).toHaveBeenCalledWith("p1");
    expect(mockPeople.getActivePerson).not.toHaveBeenCalled();
    expect(navigation.setParams).toHaveBeenCalledWith({ personId: undefined });
    expect(navigation.navigate).toHaveBeenCalledWith("PersonSwitcher");
  });

  test("Gujarati: food names, portions and headings in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<UsualDayScreen navigation={makeNavigation()} route={route()} />);
    expect(await screen.findByText("Mummyનો સામાન્ય દિવસ")).toBeTruthy();
    expect(screen.getByText("તુવેર દાળ")).toBeTruthy();
    expect(screen.getByText("ભાત")).toBeTruthy();
    expect(screen.getByText("સામાન્ય ભોજન")).toBeTruthy();
    expect(screen.getByLabelText("તુવેર દાળ કાઢો")).toBeTruthy();
  });
});
