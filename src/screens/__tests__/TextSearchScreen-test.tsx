import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import TextSearchScreen from "../TextSearchScreen";
import type { SearchCandidate } from "../../services/foodTableService";

let mockOnline = true;
const mockSearch = jest.fn();
const mockHistory = jest.fn();

jest.mock("../../services/foodTableService", () => ({
  __esModule: true,
  default: { search: (...a: unknown[]) => mockSearch(...a) },
}));
jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: {
    getSearchHistory: (...a: unknown[]) => mockHistory(...a),
    formatTimestamp: () => "12:40",
  },
}));
jest.mock("../../services/peopleService", () => ({
  __esModule: true,
  default: { getActivePerson: jest.fn(() => Promise.resolve(null)) },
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

const hits: SearchCandidate[] = [
  {
    id: "fndds:khichdi",
    nameEn: "Khichdi",
    nameGu: "ખીચડી",
    source: "fndds",
    dataQuality: "reference",
    matchedAlias: "khichdi",
    matchKind: "prefix",
    score: 0.9,
  },
  {
    id: "indb:bajra",
    nameEn: "Bajra khichdi",
    nameGu: null,
    source: "indb",
    dataQuality: "uncurated",
    matchedAlias: "bajra khichdi",
    matchKind: "substring",
    score: 0.6,
  },
];

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn() } as any;
}
const route = { key: "t", name: "TextSearch", params: undefined } as any;

beforeEach(async () => {
  mockOnline = true;
  mockSearch.mockReset().mockResolvedValue(hits);
  mockHistory.mockReset().mockResolvedValue([
    { id: "h1", timestamp: 1, foodName: "Rotli", searchText: "2 rotli", weight: 80 },
    { id: "h2", timestamp: 2, foodName: "Toor dal", weight: 200 },
    { id: "h3", timestamp: 3, foodName: "Rotli", searchText: "2 rotli", weight: 80 },
  ]);
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<TextSearchScreen />", () => {
  test("empty: the question, recent dishes from history (deduplicated), Ask AI disabled", async () => {
    const screen = await render(<TextSearchScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByText("What are you eating?")).toBeTruthy();
    expect(await screen.findByText("Recent dishes")).toBeTruthy();
    expect(screen.getAllByText("2 rotli")).toHaveLength(1);
    expect(screen.getByText("Toor dal")).toBeTruthy();
    expect(screen.getByTestId("text-ask-ai").props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  test("a recent dish fills the box and searches the table", async () => {
    const screen = await render(<TextSearchScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.press(await screen.findByLabelText("Search again for Toor dal"));
    expect(screen.getByTestId("text-input").props.value).toBe("Toor dal");
    await waitFor(() => expect(mockSearch).toHaveBeenCalledWith("Toor dal", { lang: "en", limit: 12 }));
  });

  test("typing searches the local table (debounced) and a match goes straight to Portion", async () => {
    const navigation = makeNavigation();
    const screen = await render(<TextSearchScreen navigation={navigation} route={route} />);
    await fireEvent.changeText(screen.getByTestId("text-input"), "k");
    await fireEvent.changeText(screen.getByTestId("text-input"), "khich");

    expect(await screen.findByText("From the dish table")).toBeTruthy();
    expect(mockSearch).toHaveBeenCalledTimes(1);
    expect(mockSearch).toHaveBeenCalledWith("khich", { lang: "en", limit: 12 });
    expect(screen.getByLabelText("Khichdi, ખીચડી, Verified table")).toBeTruthy();
    expect(screen.getByLabelText("Bajra khichdi, Estimate, INDB")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("hit-0"));
    expect(navigation.navigate).toHaveBeenCalledWith("Portion", {
      foodId: "fndds:khichdi",
      dishName: "Khichdi",
      source: "text",
    });
  });

  test("nothing in the table: says so, and Ask AI sends the text to Confirm", async () => {
    mockSearch.mockResolvedValue([]);
    const navigation = makeNavigation();
    const screen = await render(<TextSearchScreen navigation={navigation} route={route} />);
    await fireEvent.changeText(screen.getByTestId("text-input"), "quinoa upma");

    expect(
      await screen.findByText("“quinoa upma” isn’t in the dish table. Ask AI to estimate the numbers.")
    ).toBeTruthy();
    await fireEvent.press(screen.getByText("Ask AI about “quinoa upma”"));
    expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { query: "quinoa upma" });
  });

  test("offline: the table still answers; Ask AI is disabled with a notice", async () => {
    mockOnline = false;
    const navigation = makeNavigation();
    const screen = await render(<TextSearchScreen navigation={navigation} route={route} />);
    expect(screen.getByText("Asking AI needs a connection")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("text-input"), "khich");
    expect(await screen.findByText("Khichdi")).toBeTruthy();
    const ask = screen.getByTestId("text-ask-ai");
    expect(ask.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(ask);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  test("a failed table search offers Try again", async () => {
    mockSearch.mockRejectedValueOnce(new Error("sqlite"));
    const screen = await render(<TextSearchScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.changeText(screen.getByTestId("text-input"), "dal");
    expect(await screen.findByText("The dish table didn’t answer. Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Khichdi")).toBeTruthy();
  });

  test("the clear button is labelled and empties the box", async () => {
    const screen = await render(<TextSearchScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.changeText(screen.getByTestId("text-input"), "dal");
    await fireEvent.press(screen.getByLabelText("Clear"));
    expect(screen.getByTestId("text-input").props.value).toBe("");
  });

  test("Gujarati: question, Gujarati names first and the search asked in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<TextSearchScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByText("તમે શું ખાઓ છો?")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("text-input"), "ખીચ");
    expect(await screen.findByText("ખીચડી")).toBeTruthy();
    expect(mockSearch).toHaveBeenCalledWith("ખીચ", { lang: "gu", limit: 12 });
  });
});
