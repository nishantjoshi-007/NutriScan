import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import type { RecipeSearchResult } from "../../types/nutrition";
import type { ScreenProps } from "../../types/navigation";
import RecipeSearchScreen, { THUMBNAIL_STYLE, recipeListBand } from "../RecipeSearchScreen";

const mockSearch = jest.fn();
const mockGenerate = jest.fn();
const mockCached = jest.fn();
let mockOnline = true;

jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));
jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { searchRenalFriendlyRecipes: (...args: unknown[]) => mockSearch(...args) },
}));
jest.mock("../../services/imageGenerationService", () => ({
  __esModule: true,
  generateFoodImage: (...args: unknown[]) => mockGenerate(...args),
  getCachedImage: (...args: unknown[]) => mockCached(...args),
}));
jest.mock("expo-image", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  return {
    __esModule: true,
    Image: (props: Record<string, unknown>) => ReactModule.createElement(View, props),
  };
});
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function recipe(
  name: string,
  perServing: Partial<Record<"potassium_mg" | "phosphorus_mg" | "sodium_mg", number | null>>,
  extra = {}
) {
  return {
    name,
    description: "",
    cookingTime: "35 min",
    difficulty: "easy",
    servings: 4,
    cuisineType: "Gujarati",
    keyBenefits: [],
    mainIngredients: ["Rice", "moong dal", "lauki"],
    estimatedNutrition: { calories: 200, ...perServing },
    ...extra,
  } as unknown as RecipeSearchResult;
}

// Per serving, banded by SERVING_BANDS (K ≤150 / P ≤100 / Na ≤140 mg is low).
const lauki = recipe("Lauki khichdi", { potassium_mg: 120, phosphorus_mg: 80, sodium_mg: 90 });
const masala = recipe("Vegetable masala khichdi", { potassium_mg: 190, phosphorus_mg: 80, sodium_mg: 90 });
const bajra = recipe("Bajra khichdi", { potassium_mg: 120, phosphorus_mg: null, sodium_mg: 90 });
const papad = recipe("Papad curry", { potassium_mg: 300 });

async function renderScreen() {
  const navigation = { navigate: jest.fn(), goBack: jest.fn() };
  const route = { key: "RecipeSearch", name: "RecipeSearch", params: undefined };
  const props = { navigation, route } as unknown as ScreenProps<"RecipeSearch">;
  const screen = await render(<RecipeSearchScreen {...props} />);
  return { navigation, screen };
}

async function searchFor(screen: Awaited<ReturnType<typeof renderScreen>>["screen"], text: string) {
  await fireEvent.changeText(screen.getByLabelText("Search recipes"), text);
  await fireEvent(screen.getByLabelText("Search recipes"), "submitEditing");
}

/** Report rows as on screen, the way FlatList's viewability tracking does. */
async function showRows(screen: Awaited<ReturnType<typeof renderScreen>>["screen"], items: RecipeSearchResult[]) {
  const list = screen.getByTestId("recipe-search-list");
  await act(async () => {
    list.props.onViewableItemsChanged({
      viewableItems: items.map((item, index) => ({ item, index, key: item.name, isViewable: true })),
      changed: [],
    });
  });
}

beforeEach(async () => {
  mockOnline = true;
  mockSearch.mockReset();
  mockGenerate.mockReset().mockResolvedValue(null);
  mockCached.mockReset().mockResolvedValue(null);
  await i18n.changeLanguage("en");
});

describe("recipeListBand", () => {
  const serving = (potassium_mg: number | null, phosphorus_mg: number | null, sodium_mg: number | null) => ({
    calories: 1,
    potassium_mg,
    phosphorus_mg,
    sodium_mg,
  });

  test("bands the per-serving amounts with servingVerdict (SERVING_BANDS), never the model's words", () => {
    expect(recipeListBand(serving(150, 100, 140))).toBe("low");
    expect(recipeListBand(serving(151, 100, 140))).toBe("medium");
    expect(recipeListBand(serving(150, 101, 140))).toBe("medium");
    expect(recipeListBand(serving(150, 100, 141))).toBe("medium");
    expect(recipeListBand(serving(251, 50, 50))).toBe("high");
    // The model's old "LOW" (K < 200, P < 150, Na < 300) is medium here: 199 / 149 / 299 mg.
    expect(recipeListBand(serving(199, 149, 299))).toBe("medium");
  });

  test("missing numbers are Not checked, a known high still wins, and level words are ignored", () => {
    expect(recipeListBand(serving(120, null, 90))).toBe("unknown");
    expect(recipeListBand(serving(300, null, null))).toBe("high");
    expect(recipeListBand({ calories: 1, potassium: "low", phosphorus: "low", sodium: "low" } as never)).toBe(
      "unknown"
    );
    expect(recipeListBand({ potassium_mg: "120", phosphorus_mg: 50, sodium_mg: 50 } as never)).toBe("unknown");
    expect(recipeListBand(serving(-1, 50, 50))).toBe("unknown");
    expect(recipeListBand(undefined)).toBe("unknown");
    expect(recipeListBand(null)).toBe("unknown");
  });
});

describe("<RecipeSearchScreen /> states", () => {
  test("idle: title, labelled search field, one sentence, no model call", async () => {
    const { screen } = await renderScreen();
    expect(screen.getByText("Kidney-friendly recipes")).toBeTruthy();
    expect(screen.getByLabelText("Search recipes").props.placeholder).toBe("Search a dish or ingredient");
    expect(screen.getByTestId("recipe-search-idle")).toBeTruthy();
    expect(screen.getByText(/Kidney-friendly here means one serving/)).toBeTruthy();
    expect(mockSearch).not.toHaveBeenCalled();
  });

  test("an empty query does not search; the clear button empties the field", async () => {
    const { screen } = await renderScreen();
    await searchFor(screen, "   ");
    expect(mockSearch).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Search recipes"), "lauki");
    await fireEvent.press(screen.getByLabelText("Clear search"));
    expect(screen.getByLabelText("Search recipes").props.value).toBe("");
  });

  test("loading shows skeleton cards under the heading, then the results with tags and meta", async () => {
    let resolve: (value: RecipeSearchResult[]) => void = () => {};
    mockSearch.mockReturnValue(new Promise((r) => (resolve = r)));
    const { screen } = await renderScreen();
    await searchFor(screen, " khichdi ");

    expect(mockSearch).toHaveBeenCalledWith("khichdi");
    expect(screen.getByText("Recipes for “khichdi”")).toBeTruthy();
    expect(screen.getByText("Finding recipes…")).toBeTruthy();
    expect(screen.getByTestId("recipe-search-loading", { includeHiddenElements: true })).toBeTruthy();

    await act(async () => resolve([lauki, masala, bajra, papad]));
    expect(screen.queryByTestId("recipe-search-loading", { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText("Lauki khichdi")).toBeTruthy();
    expect(screen.getAllByText("Gujarati · 35 min · Serves 4")).toHaveLength(4);
    expect(screen.getAllByText("Rice, moong dal, lauki")).toHaveLength(4);
    expect(screen.getByTestId("recipe-tag-0-low")).toBeTruthy();
    expect(screen.getByText("Kidney-friendly")).toBeTruthy();
    expect(screen.getByTestId("recipe-tag-1-medium")).toBeTruthy();
    expect(screen.getByText("Small portion")).toBeTruthy();
    expect(screen.getByTestId("recipe-tag-2-unknown")).toBeTruthy();
    expect(screen.getByText("Not checked")).toBeTruthy();
    expect(screen.getByTestId("recipe-tag-3-high")).toBeTruthy();
    expect(screen.getByText("Information only. Follow your nephrologist’s advice.")).toBeTruthy();
  });

  test("each card is one button named by dish, meta, tag and ingredients, and opens the details", async () => {
    mockSearch.mockResolvedValue([lauki]);
    const { screen, navigation } = await renderScreen();
    await searchFor(screen, "khichdi");
    const card = await screen.findByRole("button", {
      name: "Lauki khichdi. Gujarati · 35 min · Serves 4. Kidney-friendly. Rice, moong dal, lauki",
    });
    await fireEvent.press(card);
    expect(navigation.navigate).toHaveBeenCalledWith("RecipeDetails", { recipeName: "Lauki khichdi", servings: 4 });
  });

  test("nothing found: one sentence naming the query and Clear search back to idle", async () => {
    mockSearch.mockResolvedValue([]);
    const { screen } = await renderScreen();
    await searchFor(screen, "paneer tikka");
    expect(
      await screen.findByText(
        "Nothing kidney-friendly came up for “paneer tikka”; try one main ingredient, like “lauki”."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Recipes for “paneer tikka”")).toBeNull();
    // The field's clear button and the empty state's button do the same thing.
    const empty = within(screen.getByTestId("recipe-search-empty"));
    await fireEvent.press(empty.getByRole("button", { name: "Clear search" }));
    expect(screen.getByTestId("recipe-search-idle")).toBeTruthy();
    expect(screen.getByLabelText("Search recipes").props.value).toBe("");
  });

  test("error: the sentence, the reason, Try again repeats the same search, Back leaves", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    mockSearch.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([lauki]);
    const { screen, navigation } = await renderScreen();
    await searchFor(screen, "khichdi");
    expect(await screen.findByText("The recipe search did not answer, so nothing came back this time.")).toBeTruthy();
    expect(screen.getByText("Something went wrong. Try again.")).toBeTruthy();

    const error = within(screen.getByTestId("recipe-search-error"));
    await fireEvent.press(error.getByRole("button", { name: "Back" }));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);

    await fireEvent.press(error.getByRole("button", { name: "Try again" }));
    await screen.findByText("Lauki khichdi");
    expect(mockSearch).toHaveBeenNthCalledWith(2, "khichdi");
    consoleError.mockRestore();
  });

  test("a slower earlier response never replaces a newer one", async () => {
    let resolveFirst: (value: RecipeSearchResult[]) => void = () => {};
    mockSearch.mockReturnValueOnce(new Promise((r) => (resolveFirst = r))).mockResolvedValueOnce([masala]);
    const { screen } = await renderScreen();
    await searchFor(screen, "first");
    await searchFor(screen, "second");
    await screen.findByText("Vegetable masala khichdi");
    await act(async () => resolveFirst([lauki]));
    expect(screen.queryByText("Lauki khichdi")).toBeNull();
  });
});

describe("<RecipeSearchScreen /> lazy thumbnails (D-043)", () => {
  test("nothing is generated until a row is on screen, then only that row, once, cache-first", async () => {
    mockSearch.mockResolvedValue([lauki, masala, bajra]);
    mockGenerate.mockResolvedValue("file:///cache/masala.jpg");
    const { screen } = await renderScreen();
    await searchFor(screen, "khichdi");
    await screen.findByText("Lauki khichdi");
    expect(mockGenerate).not.toHaveBeenCalled();
    expect(mockCached).not.toHaveBeenCalled();

    await showRows(screen, [masala]);
    await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
    expect(mockGenerate).toHaveBeenCalledWith("Vegetable masala khichdi", THUMBNAIL_STYLE);

    const image = await screen.findByTestId("recipe-thumb-image", { includeHiddenElements: true });
    expect(image.props.source).toEqual({ uri: "file:///cache/masala.jpg" });
    expect(image.props.cachePolicy).toBe("memory-disk");
    expect(image.props.contentFit).toBe("cover");
    expect(typeof image.props.transition).toBe("number");

    // Scrolling the same row back into view does not ask again.
    await showRows(screen, [lauki]);
    await showRows(screen, [masala]);
    await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(2));
    expect(mockGenerate.mock.calls.map((c) => c[0])).toEqual(["Vegetable masala khichdi", "Lauki khichdi"]);
  });

  test("a failed picture leaves the bowl, not a spinner", async () => {
    const debugLog = jest.spyOn(console, "log").mockImplementation(() => {});
    mockSearch.mockResolvedValue([lauki]);
    mockGenerate.mockRejectedValue(new Error("quota"));
    const { screen } = await renderScreen();
    await searchFor(screen, "khichdi");
    await screen.findByText("Lauki khichdi");
    await showRows(screen, [lauki]);
    await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("recipe-thumb-image", { includeHiddenElements: true })).toBeNull();
    expect(debugLog).toHaveBeenCalledWith("Recipe thumbnail failed");
    debugLog.mockRestore();
  });
});

describe("<RecipeSearchScreen /> offline (D-036)", () => {
  test("offline from the start: field disabled, a notice, no search, no idle prompt", async () => {
    mockOnline = false;
    const { screen } = await renderScreen();
    const field = screen.getByLabelText("Search recipes");
    expect(field.props.editable).toBe(false);
    expect(screen.getByText("Recipe search needs a connection.")).toBeTruthy();
    expect(screen.queryByTestId("recipe-search-idle")).toBeNull();
    await fireEvent(field, "submitEditing");
    expect(mockSearch).not.toHaveBeenCalled();
  });

  test("going offline keeps the results and shows cached pictures only", async () => {
    mockSearch.mockResolvedValue([lauki, masala]);
    mockCached.mockImplementation((name: string) =>
      Promise.resolve(name === "Lauki khichdi" ? "file:///cache/lauki.jpg" : null)
    );
    const { screen } = await renderScreen();
    await searchFor(screen, "khichdi");
    await screen.findByText("Lauki khichdi");

    mockOnline = false;
    await screen.rerender(
      <RecipeSearchScreen
        {...({
          navigation: { navigate: jest.fn(), goBack: jest.fn() },
          route: {},
        } as unknown as ScreenProps<"RecipeSearch">)}
      />
    );
    expect(
      screen.getByText(
        "Recipe search needs a connection. The recipes found earlier are below; only pictures saved before are shown."
      )
    ).toBeTruthy();
    expect(screen.getByText("Lauki khichdi")).toBeTruthy();

    await showRows(screen, [lauki, masala]);
    await waitFor(() => expect(mockCached).toHaveBeenCalledTimes(2));
    expect(mockCached).toHaveBeenCalledWith("Lauki khichdi", THUMBNAIL_STYLE);
    expect(mockGenerate).not.toHaveBeenCalled();
    expect(await screen.findAllByTestId("recipe-thumb-image", { includeHiddenElements: true })).toHaveLength(1);
  });
});

describe("<RecipeSearchScreen /> reconnect", () => {
  test("a cache miss while offline is generated once the connection returns", async () => {
    mockSearch.mockResolvedValue([lauki]);
    const view = await renderScreen();
    const { screen } = view;
    await searchFor(screen, "khichdi");
    await screen.findByText("Lauki khichdi");
    const rerender = async () =>
      screen.rerender(
        <RecipeSearchScreen
          {...({ navigation: view.navigation, route: {} } as unknown as ScreenProps<"RecipeSearch">)}
        />
      );

    mockOnline = false;
    await rerender();
    await showRows(screen, [lauki]);
    await waitFor(() => expect(mockCached).toHaveBeenCalledTimes(1));
    expect(mockGenerate).not.toHaveBeenCalled();

    mockOnline = true;
    await rerender();
    await waitFor(() => expect(mockGenerate).toHaveBeenCalledWith("Lauki khichdi", THUMBNAIL_STYLE));
  });
});

describe("<RecipeSearchScreen /> Gujarati", () => {
  test("title, field, heading, meta and tags read in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    mockSearch.mockResolvedValue([lauki, bajra]);
    const { screen } = await renderScreen();
    expect(screen.getByText("કિડની માટે યોગ્ય વાનગીઓ")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("વાનગીઓ શોધો"), "khichdi");
    await fireEvent(screen.getByLabelText("વાનગીઓ શોધો"), "submitEditing");
    expect(await screen.findByText("“khichdi” માટે વાનગીઓ")).toBeTruthy();
    expect(screen.getAllByText("Gujarati · 35 min · 4 જણ માટે")).toHaveLength(2);
    expect(screen.getByText("કિડની માટે યોગ્ય")).toBeTruthy();
    expect(screen.getByText("તપાસ્યું નથી")).toBeTruthy();
    // The screen is still mounted: switching back re-renders it, so let that settle inside act.
    await act(() => i18n.changeLanguage("en"));
  });
});
