import React from "react";
import { AccessibilityInfo, AppState } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import HistoryScreen, { UNDO_MS } from "../HistoryScreen";
import { historyResultsParams } from "../../navigation/historyResults";
import type { SearchHistoryItem } from "../../types/searchHistory";

let mockOnline = true;
const mockHistory = {
  getSearchHistory: jest.fn(),
  removeItem: jest.fn(),
  restoreItem: jest.fn(),
};
const mockGetActivePerson = jest.fn();

jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: {
    getSearchHistory: (...a: unknown[]) => mockHistory.getSearchHistory(...a),
    removeItem: (...a: unknown[]) => mockHistory.removeItem(...a),
    restoreItem: (...a: unknown[]) => mockHistory.restoreItem(...a),
  },
}));
jest.mock("../../services/peopleService", () => ({
  __esModule: true,
  default: { getActivePerson: (...a: unknown[]) => mockGetActivePerson(...a) },
}));
jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
}));
jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    ReactModule.useEffect(() => cb(), [cb]);
  },
}));

// "Today" is Tue 13 Oct 2026, local time (weeks start on Sunday 11 Oct).
const TODAY = new Date(2026, 9, 13, 12, 41);
const at = (day: number, month: number, hh: number, mm: number) => new Date(2026, month - 1, day, hh, mm).getTime();

type Src = "camera" | "text" | "barcode" | "recipe";
function check(
  id: string,
  en: string,
  gu: string | null,
  grams: number,
  source: Src,
  band: "low" | "medium" | "high",
  when: number
): SearchHistoryItem {
  return {
    id,
    timestamp: when,
    imageUri: source === "camera" ? `file:///${id}.jpg` : "",
    weight: grams,
    foodName: en,
    calories: 100,
    nutritionData: {},
    analysis: { foodId: source === "barcode" ? null : `ifct:${id}`, grams, source, dishNameGu: gu, band },
  } as unknown as SearchHistoryItem;
}

const rotli = check("1", "Rotli", "રોટલી", 80, "camera", "medium", at(13, 10, 12, 40));
const dalToday = check("2", "Toor dal", "તુવેર દાળ", 200, "camera", "high", at(13, 10, 12, 38));
const apple = check("3", "Apple", "સફરજન", 180, "text", "low", at(13, 10, 9, 15));
const khichdi = check("5", "Khichdi", "ખીચડી", 200, "recipe", "medium", at(12, 10, 20, 10));
const ritz = check("7", "Ritz crackers", null, 16, "barcode", "medium", at(12, 10, 15, 5));
const chips = check("12", "Lay’s Classic potato chips", null, 28, "barcode", "high", at(10, 10, 16, 40));
const dalLastWeek = check("19", "Toor dal", "તુવેર દાળ", 115, "camera", "medium", at(6, 10, 13, 15));
const dalSeptember = check("25", "Toor dal", "તુવેર દાળ", 200, "text", "high", at(26, 9, 13, 0));
// Saved before the rebuild: no analysis, no renal data (unknown, never "Safe").
const legacy = {
  id: "old",
  timestamp: at(20, 9, 19, 30),
  imageUri: "",
  weight: 150,
  foodName: "Mystery Curry",
  calories: 250,
  searchType: "text_search",
  nutritionData: { macros: { protein: 1 }, vitamins: {}, minerals: {} },
} as unknown as SearchHistoryItem;

function flatStyle(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(3).filter(Boolean));
}

const ALL = [rotli, dalToday, apple, khichdi, ritz, chips, dalLastWeek, dalSeptember, legacy];

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn() } as any;
}
const route = (params?: { removeId?: string }) => ({ key: "history", name: "History", params }) as any;

async function show(navigation = makeNavigation(), params?: { removeId?: string }) {
  const screen = await render(<HistoryScreen navigation={navigation} route={route(params)} />);
  return { screen, navigation };
}

beforeEach(async () => {
  jest.useFakeTimers({ now: TODAY });
  mockOnline = true;
  mockHistory.getSearchHistory.mockReset().mockResolvedValue([...ALL]);
  mockHistory.removeItem.mockReset().mockImplementation(async (id: string) => ALL.find((i) => i.id === id) ?? null);
  mockHistory.restoreItem.mockReset().mockResolvedValue(undefined);
  mockGetActivePerson.mockReset().mockResolvedValue({ id: "p1", name: "Mummy", createdAt: "" });
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("<HistoryScreen /> by day", () => {
  test("title, person and count, week and month headings, sticky day headings with counts", async () => {
    const { screen } = await show();
    expect(await screen.findByText("Mummy · 9 checks, kept on this phone")).toBeTruthy();
    expect(screen.getByRole("header", { name: "History" })).toBeTruthy();
    expect(screen.getByText("This week")).toBeTruthy();
    expect(screen.getByText("Last week")).toBeTruthy();
    expect(screen.getByText("September")).toBeTruthy();

    const today = screen.getByTestId("history-day-2026-10-13");
    expect(within(today).getByText("Today · Tue 13 Oct")).toBeTruthy();
    expect(within(today).getByText("3 checks")).toBeTruthy();
    expect(within(screen.getByTestId("history-day-2026-10-12")).getByText("Yesterday · Mon 12 Oct")).toBeTruthy();
    expect(within(screen.getByTestId("history-day-2026-10-10")).getByText("Saturday 10 Oct")).toBeTruthy();
    expect(within(screen.getByTestId("history-day-2026-10-10")).getByText("1 check")).toBeTruthy();
  });

  test("rows: dish with the Gujarati name beside it, source and grams, verdict word and 24-hour time", async () => {
    const { screen } = await show();
    expect(await screen.findByLabelText("Rotli, રોટલી, Photo, 80 g, Caution, 12:40")).toBeTruthy();
    expect(screen.getByLabelText("Apple, સફરજન, Typed, 180 g, Safe, 09:15")).toBeTruthy();
    expect(screen.getByLabelText("Khichdi, ખીચડી, Recipe, 200 g, Caution, 20:10")).toBeTruthy();
    expect(screen.getByLabelText("Ritz crackers, Barcode, 16 g, Caution, 15:05")).toBeTruthy();
  });

  test("an older item without renal data is Not available, never Safe", async () => {
    const { screen } = await show();
    expect(await screen.findByLabelText("Mystery Curry, Typed, 150 g, Not available, 19:30")).toBeTruthy();
    expect(within(screen.getByTestId("history-band-old")).getByText("Not available")).toBeTruthy();
  });

  test("a row opens Results with exactly Home's params, for new and older items", async () => {
    const { screen, navigation } = await show();
    await fireEvent.press(await screen.findByTestId("history-row-1"));
    expect(navigation.navigate).toHaveBeenLastCalledWith("Results", historyResultsParams(rotli));
    expect(navigation.navigate).toHaveBeenLastCalledWith("Results", {
      source: "camera",
      weight: 80,
      grams: 80,
      foodId: "ifct:1",
      modelEstimate: undefined,
      barcode: undefined,
      photoUri: "file:///1.jpg",
      foodName: "Rotli",
      historyId: "1",
    });
    await fireEvent.press(screen.getByTestId("history-row-old"));
    expect(navigation.navigate).toHaveBeenLastCalledWith("Results", historyResultsParams(legacy));
    expect(navigation.navigate.mock.calls[1][1]).toMatchObject({ source: "history", weight: 150, historyId: "old" });
  });
});

describe("<HistoryScreen /> search", () => {
  test("filters live on English names, case- and accent-insensitive, with a count", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "DAL");
    expect(screen.getByText("3 checks match “DAL”")).toBeTruthy();
    expect(screen.getByTestId("history-row-2")).toBeTruthy();
    expect(screen.getByTestId("history-row-19")).toBeTruthy();
    expect(screen.getByTestId("history-row-25")).toBeTruthy();
    expect(screen.queryByTestId("history-row-1")).toBeNull();
    expect(screen.queryByText("This week")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "khíchdi");
    expect(screen.getByText("1 check matches “khíchdi”")).toBeTruthy();
    expect(screen.getByTestId("history-row-5")).toBeTruthy();
  });

  test("filters on Gujarati names too", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "દાળ");
    expect(screen.getByText("3 checks match “દાળ”")).toBeTruthy();
    expect(screen.queryByTestId("history-row-3")).toBeNull();
  });

  test("no match: one sentence and Clear search; the clear button is labelled", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "pizza");
    expect(screen.getByText("No checks match “pizza”.")).toBeTruthy();
    expect(screen.queryByTestId("history-row-1")).toBeNull();
    // The icon in the field and the button under the sentence both say what they do.
    expect(screen.getAllByRole("button", { name: "Clear search" })).toHaveLength(2);
    expect(screen.getByTestId("history-clear").props.accessibilityLabel).toBe("Clear search");

    await fireEvent.press(screen.getAllByRole("button", { name: "Clear search" })[1]);
    expect(screen.queryByText(/No checks match/)).toBeNull();
    expect(screen.getByTestId("history-row-1")).toBeTruthy();
  });
});

describe("<HistoryScreen /> by dish", () => {
  test("dishes by frequency, each opening to its dated checks", async () => {
    const { screen, navigation } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.press(screen.getByRole("button", { name: "By dish" }));
    expect(screen.getByRole("button", { name: "By dish" }).props.accessibilityState).toMatchObject({ selected: true });

    const names = screen.getAllByTestId(/^history-dish-/).map((b) => b.props.accessibilityLabel as string);
    expect(names[0]).toBe("Toor dal, તુવેર દાળ, 3 checks · last today");
    expect(screen.queryByText("This week")).toBeNull();

    const dal = screen.getByTestId("history-dish-toor dal");
    expect(dal.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId("history-row-19")).toBeNull();
    await fireEvent.press(dal);
    expect(screen.getByTestId("history-dish-toor dal").props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByText("Today · 12:38")).toBeTruthy();
    expect(screen.getByText("Tue 6 Oct · 13:15")).toBeTruthy();
    expect(screen.getByText("Sat 26 Sep · 13:00")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("history-row-19"));
    expect(navigation.navigate).toHaveBeenLastCalledWith("Results", historyResultsParams(dalLastWeek));
  });

  test("a search opens every matching dish", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.press(screen.getByRole("button", { name: "By dish" }));
    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "dal");
    expect(screen.getByTestId("history-dish-toor dal").props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId("history-row-25")).toBeTruthy();
  });
});

describe("<HistoryScreen /> by dish: collapsing while searching", () => {
  test("a dish can be collapsed during a search, and the manual open state returns when it clears", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.press(screen.getByRole("button", { name: "By dish" }));
    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "dal");
    expect(screen.getByTestId("history-row-25")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("history-dish-toor dal"));
    expect(screen.getByTestId("history-dish-toor dal").props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId("history-row-25")).toBeNull();
    await fireEvent.press(screen.getByTestId("history-dish-toor dal"));
    expect(screen.getByTestId("history-row-25")).toBeTruthy();

    // Collapse it, clear the search: it was never opened by hand, so it stays closed; searching again
    // starts open (the collapse was forgotten).
    await fireEvent.press(screen.getByTestId("history-dish-toor dal"));
    await fireEvent.press(screen.getByTestId("history-clear"));
    expect(screen.getByTestId("history-dish-toor dal").props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.changeText(screen.getByLabelText("Find a dish"), "dal");
    expect(screen.getByTestId("history-dish-toor dal").props.accessibilityState).toMatchObject({ expanded: true });
  });

  test("each dish is its own section: every open check is a row of its own, keys do not clash", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    await fireEvent.press(screen.getByRole("button", { name: "By dish" }));
    await fireEvent.press(screen.getByTestId("history-dish-toor dal"));
    await fireEvent.press(screen.getByTestId("history-dish-rotli"));
    expect(screen.getByTestId("history-row-1")).toBeTruthy();
    expect(screen.getByTestId("history-row-2")).toBeTruthy();
  });
});

describe("<HistoryScreen /> clock", () => {
  test("coming back to the front after midnight refreshes Today and Yesterday", async () => {
    let handler: (state: string) => void = () => {};
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, h) => {
      handler = h as (state: string) => void;
      return { remove: jest.fn() } as any;
    });
    const { screen } = await show();
    const today = await screen.findByTestId("history-day-2026-10-13");
    expect(within(today).getByText("Today · Tue 13 Oct")).toBeTruthy();

    jest.setSystemTime(new Date(2026, 9, 14, 0, 5));
    await act(async () => handler("active"));
    expect(within(screen.getByTestId("history-day-2026-10-13")).getByText("Yesterday · Tue 13 Oct")).toBeTruthy();
  });
});

describe("<HistoryScreen /> Edit state", () => {
  test("the header action reports Edit / Done as selected", async () => {
    const { screen } = await show();
    await screen.findByTestId("history-row-1");
    expect(screen.getByRole("button", { name: "Edit" }).props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("button", { name: "Done" }).props.accessibilityState).toMatchObject({ selected: true });
  });
});

describe("<HistoryScreen /> removing a check", () => {
  test("Edit shows a labelled bin per row that opens the confirm sheet; Done hides them", async () => {
    const { screen, navigation } = await show();
    await screen.findByTestId("history-row-1");
    expect(screen.queryByLabelText("Remove Rotli, Today 12:40")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText("Tap the bin beside a check to remove it.")).toBeTruthy();
    expect(screen.getByLabelText("Remove Toor dal, Sat 26 Sep 13:00")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Remove Rotli, Today 12:40"));
    expect(navigation.navigate).toHaveBeenCalledWith("HistoryRemove", { id: "1" });

    await fireEvent.press(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByLabelText("Remove Rotli, Today 12:40")).toBeNull();
  });

  test("a confirmed removal takes the row out with Undo; Undo restores the same item", async () => {
    const navigation = makeNavigation();
    const { screen } = await show(navigation);
    await screen.findByTestId("history-row-1");

    await screen.rerender(<HistoryScreen navigation={navigation} route={route({ removeId: "1" })} />);
    expect(await screen.findByText("Rotli removed from history.")).toBeTruthy();
    expect(mockHistory.removeItem).toHaveBeenCalledWith("1");
    expect(navigation.setParams).toHaveBeenCalledWith({ removeId: undefined });
    expect(screen.queryByTestId("history-row-1")).toBeNull();
    expect(screen.getByText("Mummy · 8 checks, kept on this phone")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
    expect(mockHistory.restoreItem).toHaveBeenCalledWith(rotli);
    expect(await screen.findByTestId("history-row-1")).toBeTruthy();
    expect(screen.queryByText("Rotli removed from history.")).toBeNull();
    expect(screen.getByText("Mummy · 9 checks, kept on this phone")).toBeTruthy();
  });

  test("the Undo notice goes after about six seconds", async () => {
    const { screen } = await show(makeNavigation(), { removeId: "3" });
    expect(await screen.findByText("Apple removed from history.")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS - 100);
    });
    expect(screen.getByText("Apple removed from history.")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(screen.queryByText("Apple removed from history.")).toBeNull();
    expect(screen.queryByTestId("history-row-3")).toBeNull();
  });

  test("a failed removal says so in place and keeps the row", async () => {
    mockHistory.removeItem.mockRejectedValueOnce(new Error("disk"));
    const { screen } = await show(makeNavigation(), { removeId: "1" });
    expect(await screen.findByText("Couldn’t remove the check. It is still in history.")).toBeTruthy();
    expect(screen.getByTestId("history-row-1")).toBeTruthy();
  });

  test("a failed Undo stays on screen with Undo to try again", async () => {
    mockHistory.restoreItem.mockRejectedValueOnce(new Error("disk"));
    const { screen } = await show(makeNavigation(), { removeId: "1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Couldn’t bring Rotli back. Try Undo again.")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS * 2);
    });
    await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByTestId("history-row-1")).toBeTruthy();
    expect(mockHistory.restoreItem).toHaveBeenCalledTimes(2);
  });
});

describe("<HistoryScreen /> the removal notices", () => {
  test("the Undo notice sits outside the list, is announced, and can be dismissed", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { screen } = await show(makeNavigation(), { removeId: "3" });
    const notice = await screen.findByTestId("history-undo");
    expect(announce).toHaveBeenCalledWith("Apple removed from history.");
    // A pinned strip, not a child of the list header (which scrolls away).
    expect(
      flatStyle(notice.parent?.props.style).position ?? flatStyle(notice.parent?.parent?.props.style).position
    ).toBe("absolute");
    await fireEvent.press(screen.getByTestId("history-undo-dismiss"));
    expect(screen.queryByText("Apple removed from history.")).toBeNull();
    expect(mockHistory.restoreItem).not.toHaveBeenCalled();
  });

  test("with a screen reader on, the Undo notice does not time out", async () => {
    jest.spyOn(AccessibilityInfo, "isScreenReaderEnabled").mockResolvedValue(true);
    const { screen } = await show(makeNavigation(), { removeId: "3" });
    expect(await screen.findByText("Apple removed from history.")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS * 3);
    });
    expect(screen.getByText("Apple removed from history.")).toBeTruthy();
  });

  test("the failed-removal notice can be dismissed and goes when Edit toggles", async () => {
    mockHistory.removeItem.mockRejectedValue(new Error("disk"));
    const navigation = makeNavigation();
    const { screen } = await show(navigation, { removeId: "1" });
    expect(await screen.findByText(/Couldn’t remove the check/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("history-remove-failed-dismiss"));
    expect(screen.queryByText(/Couldn’t remove the check/)).toBeNull();

    await screen.rerender(<HistoryScreen navigation={navigation} route={route({ removeId: "2" })} />);
    expect(await screen.findByText(/Couldn’t remove the check/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByText(/Couldn’t remove the check/)).toBeNull();
  });

  test("a failed Undo can be dismissed", async () => {
    mockHistory.restoreItem.mockRejectedValueOnce(new Error("disk"));
    const { screen } = await show(makeNavigation(), { removeId: "1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/Couldn’t bring Rotli back/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("history-undo-failed-dismiss"));
    expect(screen.queryByText(/Couldn’t bring Rotli back/)).toBeNull();
  });

  test("while an Undo has failed, the bin refuses a new removal", async () => {
    mockHistory.restoreItem.mockRejectedValueOnce(new Error("disk"));
    const { screen, navigation } = await show(makeNavigation(), { removeId: "1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByText(/Couldn’t bring Rotli back/);
    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));
    await fireEvent.press(screen.getByLabelText("Remove Apple, Today 09:15"));
    expect(navigation.navigate).not.toHaveBeenCalledWith("HistoryRemove", expect.anything());
    expect(screen.getByText(/Couldn’t bring Rotli back/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId("history-undo-failed-dismiss"));
    await fireEvent.press(screen.getByLabelText("Remove Apple, Today 09:15"));
    expect(navigation.navigate).toHaveBeenCalledWith("HistoryRemove", { id: "3" });
  });
});

describe("<HistoryScreen /> states", () => {
  test("loading shows a skeleton with a spoken label and a way back", async () => {
    mockHistory.getSearchHistory.mockReturnValue(new Promise(() => {}));
    const { screen, navigation } = await show();
    expect(screen.getByLabelText("Loading history")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("a failed read is an error with Try again and Back, never an empty history", async () => {
    mockHistory.getSearchHistory.mockRejectedValueOnce(new Error("storage"));
    const { screen, navigation } = await show();
    expect(
      await screen.findByText("History couldn’t be read on this phone. Your checks have not been deleted.")
    ).toBeTruthy();
    expect(screen.queryByText(/No checks yet/)).toBeNull();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByTestId("history-row-1")).toBeTruthy();

    mockHistory.getSearchHistory.mockRejectedValueOnce(new Error("storage"));
    const second = await show(navigation);
    await second.screen.findByText(/History couldn’t be read/);
    const backs = second.screen.getAllByRole("button", { name: "Back" });
    await fireEvent.press(backs[backs.length - 1]);
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("empty: one sentence and Take a photo", async () => {
    mockHistory.getSearchHistory.mockResolvedValue([]);
    const { screen, navigation } = await show();
    expect(await screen.findByText("No checks yet. Every dish you check is kept here, newest first.")).toBeTruthy();
    expect(screen.getByText("Mummy · nothing checked yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Take a photo" }));
    expect(navigation.navigate).toHaveBeenCalledWith("Camera");
  });

  test("no active person: the line leaves the name out", async () => {
    mockGetActivePerson.mockResolvedValue(null);
    const { screen } = await show();
    expect(await screen.findByText("9 checks, kept on this phone")).toBeTruthy();
  });

  test("offline: the neutral banner shows and the list still works", async () => {
    mockOnline = false;
    const { screen, navigation } = await show();
    expect(await screen.findByTestId("offline-banner")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("history-row-1"));
    expect(navigation.navigate).toHaveBeenCalledWith("Results", historyResultsParams(rotli));
  });

  test("offline and empty: no photo action", async () => {
    mockOnline = false;
    mockHistory.getSearchHistory.mockResolvedValue([]);
    const { screen } = await show();
    expect(await screen.findByText(/No checks yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take a photo" })).toBeNull();
  });
});

describe("<HistoryScreen /> Gujarati", () => {
  test("Gujarati first with English beside it, Gujarati dates and search", async () => {
    await i18n.changeLanguage("gu");
    const { screen } = await show();
    expect(await screen.findByLabelText("રોટલી, Rotli, ફોટો, 80 ગ્રા, સાવધાન, 12:40")).toBeTruthy();
    expect(screen.getByRole("header", { name: "ઇતિહાસ" })).toBeTruthy();
    expect(screen.getByText("Mummy · 9 તપાસ, આ ફોન પર સચવાયેલી")).toBeTruthy();
    expect(screen.getByText("આ અઠવાડિયે")).toBeTruthy();
    expect(within(screen.getByTestId("history-day-2026-10-13")).getByText("આજે · મંગળ 13 ઑક્ટો")).toBeTruthy();
    expect(screen.getByText("સપ્ટેમ્બર")).toBeTruthy();
    // A barcode item without a Gujarati name keeps its English name alone.
    expect(screen.getByLabelText("Ritz crackers, બારકોડ, 16 ગ્રા, સાવધાન, 15:05")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("વાનગી શોધો"), "દાળ");
    expect(screen.getByText("“દાળ” માટે 3 તપાસ મળી")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "બદલો" }));
    expect(screen.getByLabelText("કાઢો: તુવેર દાળ, આજે 12:38")).toBeTruthy();
  });
});
