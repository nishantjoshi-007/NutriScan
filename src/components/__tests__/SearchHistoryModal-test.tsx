import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import SearchHistoryModal from "../SearchHistoryModal";
import searchHistoryService from "../../services/searchHistoryService";
import type { SearchHistoryItem } from "../../types/searchHistory";

const mockItems = [
  {
    id: "1",
    timestamp: 1,
    imageUri: "",
    weight: 150,
    foodName: "Dal",
    calories: 180,
    nutritionData: { macros: {}, vitamins: {}, minerals: {}, renalDiet: { overallSafetyFlag: "caution" } },
  },
  {
    id: "2",
    timestamp: 2,
    imageUri: "",
    weight: 100,
    foodName: "Banana",
    calories: 89,
    nutritionData: { macros: {}, vitamins: {}, minerals: {} }, // renalDiet missing -> unknown
  },
] as unknown as SearchHistoryItem[];

jest.mock("../../services/searchHistoryService", () => ({
  __esModule: true,
  default: {
    getSearchHistory: jest.fn(() => Promise.resolve(mockItems)),
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const noop = () => {};

describe("<SearchHistoryModal />", () => {
  beforeEach(() => jest.clearAllMocks());

  test("renders the stored items with units, and their safety status", async () => {
    const screen = await render(<SearchHistoryModal visible onClose={noop} onItemSelect={noop} />);
    await screen.findByText("Dal");
    screen.getByText("Banana");
    screen.getByText("150 g");
    screen.getByText("180 kcal");
    screen.getByLabelText("Use with caution");
    screen.getByLabelText("Not assessed");
    expect(screen.queryByText("Safe")).toBeNull();
  });

  test("filters by the typed text and shows the empty state when nothing matches", async () => {
    const screen = await render(<SearchHistoryModal visible onClose={noop} onItemSelect={noop} />);
    await screen.findByText("Dal");

    const input = screen.getByPlaceholderText("Text Search");
    await fireEvent.changeText(input, "ban");
    expect(screen.queryByText("Dal")).toBeNull();
    screen.getByText("Banana");
    screen.getByText("Recent Scans (1)");

    await fireEvent.changeText(input, "zzz");
    expect(screen.queryByText("Banana")).toBeNull();
    screen.getByText("No scans match");
    screen.getByText("Try a different food name.");
  });

  test("a rejected load shows an inline error (no alert) and retry reloads", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    (searchHistoryService.getSearchHistory as jest.Mock).mockRejectedValueOnce(new Error("storage down"));

    const screen = await render(<SearchHistoryModal visible onClose={noop} onItemSelect={noop} />);
    await screen.findByText("Failed to load search history. Please try again later.");
    // The sheet stays usable around the error: header and search are still there.
    screen.getByLabelText("Close");
    screen.getByPlaceholderText("Text Search");
    expect(screen.queryByText("No scans yet")).toBeNull();
    expect(screen.queryByText("Dal")).toBeNull();
    expect(searchHistoryService.getSearchHistory).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText("Try again"));

    expect(searchHistoryService.getSearchHistory).toHaveBeenCalledTimes(2);
    await screen.findByText("Dal");
    expect(screen.queryByText("Failed to load search history. Please try again later.")).toBeNull();
    error.mockRestore();
  });

  test("shows the no-scans empty state when history is empty", async () => {
    (searchHistoryService.getSearchHistory as jest.Mock).mockResolvedValueOnce([]);
    const screen = await render(<SearchHistoryModal visible onClose={noop} onItemSelect={noop} />);
    await screen.findByText("No scans yet");
  });

  test("close button is labelled and selecting an item closes then reports it", async () => {
    const onClose = jest.fn();
    const onItemSelect = jest.fn();
    const screen = await render(<SearchHistoryModal visible onClose={onClose} onItemSelect={onItemSelect} />);
    await screen.findByText("Dal");

    await fireEvent.press(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText("Dal"));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onItemSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "1", foodName: "Dal" }));
  });
});
