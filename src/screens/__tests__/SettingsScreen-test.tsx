import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import SettingsScreen, { parseLimit } from "../SettingsScreen";
import { THEME_STORAGE_KEY, ThemeProvider } from "../../theme/ThemeProvider";
import { CKD_DAILY_LIMITS } from "../../constants/ckdLimits";
import type { Person } from "../../services/peopleService";
import type { SourceAttribution } from "../../services/foodTableService";

const mockPeople: Record<string, jest.Mock> = {};
const mockFoods: Record<string, jest.Mock> = {};

jest.mock("../../services/peopleService", () => {
  const names = ["listPeople", "getActivePerson", "getLimits", "setLimits"];
  const service: Record<string, unknown> = {};
  for (const n of names) service[n] = (...args: unknown[]) => mockPeople[n](...args);
  return { __esModule: true, PERSON_NAME_MAX_LENGTH: 60, default: service };
});

jest.mock("../../services/foodTableService", () => ({
  __esModule: true,
  default: {
    attribution: (...args: unknown[]) => mockFoods.attribution(...args),
    dataVersion: (...args: unknown[]) => mockFoods.dataVersion(...args),
  },
}));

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

const mummy: Person = { id: "p1", name: "Mummy", createdAt: "2026-10-01T00:00:00.000Z" };
const kaka: Person = { id: "p2", name: "Kaka", createdAt: "2026-10-02T00:00:00.000Z" };
const SOURCES: SourceAttribution[] = [
  {
    source: "fndds",
    name: "USDA FNDDS 2021–2023",
    version: "2024-10-31",
    licence: "CC0-1.0",
    attribution: "U.S. Department of Agriculture, Agricultural Research Service.",
    url: "https://fdc.nal.usda.gov/",
    note: null,
  },
  {
    source: "indb",
    name: "Indian Nutrient Databank (INDB)",
    version: "fbdb62b",
    licence: "unstated",
    attribution: "Vijayakumar A, et al. Current Developments in Nutrition 2024.",
    url: "https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-",
    note: "No licence is stated for the data.",
  },
];

function setUp(active: Person | null = mummy) {
  mockPeople.listPeople = jest.fn(() => Promise.resolve([mummy, kaka]));
  mockPeople.getActivePerson = jest.fn(() => Promise.resolve(active));
  mockPeople.getLimits = jest.fn(() => Promise.resolve({ ...CKD_DAILY_LIMITS, potassium: 1800 }));
  mockPeople.setLimits = jest.fn((_id: string, limits: object) => Promise.resolve({ ...CKD_DAILY_LIMITS, ...limits }));
  mockFoods.attribution = jest.fn(() => Promise.resolve(SOURCES));
  mockFoods.dataVersion = jest.fn(() => Promise.resolve("2026.10.1"));
}

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn() } as any;
}
const route = { key: "set", name: "Settings", params: undefined } as any;

async function show(navigation = makeNavigation()) {
  return render(
    <ThemeProvider>
      <SettingsScreen navigation={navigation} route={route} />
    </ThemeProvider>
  );
}

beforeEach(async () => {
  setUp();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("parseLimit", () => {
  test("never below 1", () => {
    expect(parseLimit("1")).toBe(1);
    expect(parseLimit("2000")).toBe(2000);
    expect(parseLimit("40,5")).toBe(40.5);
    expect(parseLimit("0.5")).toBeNull();
    expect(parseLimit("0")).toBeNull();
    expect(parseLimit("-5")).toBeNull();
    expect(parseLimit("")).toBeNull();
    expect(parseLimit("abc")).toBeNull();
  });
});

describe("<SettingsScreen />", () => {
  test("shows language, theme, people, the active person's limits, sources and about", async () => {
    const screen = await show();
    expect(screen.getByText("Settings")).toBeTruthy();
    expect(screen.getByLabelText("English")).toBeTruthy();
    expect(screen.getByLabelText("ગુજરાતી")).toBeTruthy();
    expect(screen.getByText("System")).toBeTruthy();

    expect(await screen.findByText("Daily limits for Mummy")).toBeTruthy();
    expect(screen.getByLabelText("Mummy, Now showing")).toBeTruthy();
    expect(screen.getByLabelText("Kaka")).toBeTruthy();
    expect(screen.getByText("From your nephrologist · ask before changing")).toBeTruthy();
    expect(screen.getByLabelText("Potassium limit, in mg").props.value).toBe("1800");
    expect(screen.getByLabelText("Protein limit, in g").props.value).toBe("40");
    expect(screen.getByLabelText("Energy limit, in kcal").props.value).toBe("2000");

    expect(await screen.findByText("Indian Nutrient Databank (INDB)")).toBeTruthy();
    expect(screen.getByText("No licence is stated for this data.")).toBeTruthy();
    expect(screen.getByText(/not checked against a second source/)).toBeTruthy();
    expect(screen.getByText("Public domain (CC0 1.0).")).toBeTruthy();
    expect(screen.getByText(/Open Database License \(ODbL\)/)).toBeTruthy();
    expect(screen.getByText("Food table version 2026.10.1")).toBeTruthy();
    expect(screen.getByText("NutriScan 1.3.0")).toBeTruthy();
    expect(screen.getByText("Not medical advice")).toBeTruthy();
  });

  test("rejects a limit below 1 and saves valid limits for the active person", async () => {
    const screen = await show();
    const potassium = await screen.findByLabelText("Potassium limit, in mg");
    await fireEvent.changeText(potassium, "0");
    await fireEvent.changeText(screen.getByLabelText("Sodium limit, in mg"), "abc");
    await fireEvent.press(screen.getByText("Save limits"));
    expect(screen.getAllByText("Enter a number of 1 or more.")).toHaveLength(2);
    expect(mockPeople.setLimits).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText("Potassium limit, in mg"), "1500");
    await fireEvent.changeText(screen.getByLabelText("Sodium limit, in mg"), "1800");
    await fireEvent.press(screen.getByText("Save limits"));
    await waitFor(() =>
      expect(mockPeople.setLimits).toHaveBeenCalledWith("p1", {
        potassium: 1500,
        phosphorus: 800,
        sodium: 1800,
        protein: 40,
        calories: 2000,
      })
    );
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.queryByText("Enter a number of 1 or more.")).toBeNull();
  });

  test("the standard limits fill the fields until saved", async () => {
    const screen = await show();
    expect((await screen.findByLabelText("Potassium limit, in mg")).props.value).toBe("1800");
    await fireEvent.press(screen.getByText("Use the standard limits"));
    expect(screen.getByLabelText("Potassium limit, in mg").props.value).toBe(String(CKD_DAILY_LIMITS.potassium));
    expect(mockPeople.setLimits).not.toHaveBeenCalled();
  });

  test("a failed save says so in place", async () => {
    mockPeople.setLimits = jest.fn(() => Promise.reject(new Error("disk")));
    const screen = await show();
    await screen.findByLabelText("Potassium limit, in mg");
    await fireEvent.press(screen.getByText("Save limits"));
    expect(await screen.findByText("Couldn’t save the limits. Try again.")).toBeTruthy();
  });

  test("people rows open the switcher and the usual day row opens the editor", async () => {
    const navigation = makeNavigation();
    const screen = await show(navigation);
    await fireEvent.press(await screen.findByLabelText("Kaka"));
    expect(navigation.navigate).toHaveBeenCalledWith("PersonSwitcher");
    await fireEvent.press(screen.getByLabelText("Add person"));
    expect(navigation.navigate).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByLabelText("Mummy’s usual day"));
    expect(navigation.navigate).toHaveBeenCalledWith("UsualDay");
  });

  test("with nobody chosen there are no limits to edit", async () => {
    setUp(null);
    const screen = await show();
    expect(await screen.findByText("Add a person to set their daily limits.")).toBeTruthy();
    expect(screen.queryByText("Save limits")).toBeNull();
    expect(mockPeople.getLimits).not.toHaveBeenCalled();
  });

  test("source and people failures each offer Try again", async () => {
    mockFoods.attribution = jest.fn(() => Promise.reject(new Error("db")));
    mockPeople.listPeople = jest.fn(() => Promise.reject(new Error("disk")));
    const screen = await show();
    expect(await screen.findByText("Couldn’t read the food table’s sources.")).toBeTruthy();
    expect(screen.getByText("Couldn’t load the people on this phone.")).toBeTruthy();

    setUp();
    const retries = screen.getAllByText("Try again");
    expect(retries).toHaveLength(2);
    await fireEvent.press(retries[0]);
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Food table version 2026.10.1")).toBeTruthy();
    expect(await screen.findByText("Daily limits for Mummy")).toBeTruthy();
  });

  test("theme picker stores the choice", async () => {
    const setItem = jest.spyOn(AsyncStorage, "setItem");
    const screen = await show();
    await fireEvent.press(screen.getByText("Dark"));
    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, "dark");
  });

  test("switching to Gujarati relabels the screen", async () => {
    const screen = await show();
    await screen.findByText("Daily limits for Mummy");
    await fireEvent.press(screen.getByLabelText("ગુજરાતી"));
    await waitFor(() => expect(i18n.language).toBe("gu"));
    expect(await screen.findByText("સેટિંગ્સ")).toBeTruthy();
    expect(screen.getByText("Mummyની દૈનિક મર્યાદા")).toBeTruthy();
    expect(screen.getByText("આંકડા ક્યાંથી આવે છે")).toBeTruthy();
    expect(screen.getByLabelText("પોટેશિયમની મર્યાદા, મિગ્રામાં")).toBeTruthy();
  });
});
