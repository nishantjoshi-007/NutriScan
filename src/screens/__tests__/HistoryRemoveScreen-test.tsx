import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import HistoryRemoveScreen from "../HistoryRemoveScreen";
import type { SearchHistoryItem } from "../../types/searchHistory";

const mockGetHistory = jest.fn();
const mockGetActivePerson = jest.fn();

jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: { getSearchHistory: (...a: unknown[]) => mockGetHistory(...a) },
}));
jest.mock("../../services/peopleService", () => ({
  __esModule: true,
  default: { getActivePerson: (...a: unknown[]) => mockGetActivePerson(...a) },
}));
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

const dal = {
  id: "2",
  timestamp: new Date(2026, 9, 13, 12, 38).getTime(),
  imageUri: "file:///2.jpg",
  weight: 200,
  foodName: "Toor dal",
  calories: 230,
  nutritionData: {},
  analysis: { foodId: "ifct:dal", grams: 200, source: "camera", dishNameGu: "તુવેર દાળ", band: "high" },
} as unknown as SearchHistoryItem;

function makeNavigation() {
  return { goBack: jest.fn(), popTo: jest.fn() } as any;
}
const route = { key: "rm", name: "HistoryRemove", params: { id: "2" } } as any;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 9, 13, 12, 41) });
  mockGetHistory.mockReset().mockResolvedValue([dal]);
  mockGetActivePerson.mockReset().mockResolvedValue({ id: "p1", name: "Mummy", createdAt: "" });
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("<HistoryRemoveScreen />", () => {
  test("shows the check, one sentence, Keep and Remove", async () => {
    const screen = await render(<HistoryRemoveScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByRole("header", { name: "Remove this check?" })).toBeTruthy();
    expect(screen.getByLabelText("Toor dal, તુવેર દાળ, Photo, 200 g, Avoid, Today 12:38")).toBeTruthy();
    // The source line is drawn but spoken through the row label.
    expect(screen.getByText("Photo", { includeHiddenElements: true })).toBeTruthy();
    expect(
      await screen.findByText("It comes off Mummy’s history on this phone. You can undo it straight after.")
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
  });

  test("Keep closes the sheet and removes nothing", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HistoryRemoveScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByRole("button", { name: "Keep" }));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  test("Remove hands the id back to History, which removes it and offers Undo", async () => {
    const navigation = makeNavigation();
    const screen = await render(<HistoryRemoveScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByRole("button", { name: "Remove" }));
    expect(navigation.popTo).toHaveBeenCalledWith("History", { removeId: "2" }, { merge: true });
  });

  test("without an active person the sentence leaves the name out", async () => {
    mockGetActivePerson.mockResolvedValue(null);
    const screen = await render(<HistoryRemoveScreen navigation={makeNavigation()} route={route} />);
    expect(
      await screen.findByText("It comes off the history on this phone. You can undo it straight after.")
    ).toBeTruthy();
  });

  test("an item that is already gone: a notice and Keep only", async () => {
    mockGetHistory.mockResolvedValue([]);
    const screen = await render(<HistoryRemoveScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("This check is no longer in history.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  test("a failed read offers Try again and never Remove", async () => {
    mockGetHistory.mockRejectedValueOnce(new Error("disk"));
    const screen = await render(<HistoryRemoveScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("This check couldn’t be read. Nothing was removed.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByRole("button", { name: "Remove" })).toBeTruthy();
  });

  test("Gujarati", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<HistoryRemoveScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByRole("header", { name: "આ તપાસ કાઢી નાખવી છે?" })).toBeTruthy();
    expect(screen.getByLabelText("તુવેર દાળ, Toor dal, ફોટો, 200 ગ્રા, ટાળો, આજે 12:38")).toBeTruthy();
    expect(screen.getByRole("button", { name: "રહેવા દો" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "કાઢો" })).toBeTruthy();
  });
});
