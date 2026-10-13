import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import KitGalleryScreen from "../KitGalleryScreen";
import { ThemeProvider, type ResolvedScheme } from "../../theme/ThemeProvider";
import { darkTheme, lightTheme } from "../../theme/theme";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("../../network/NetworkProvider", () => ({ useIsOnline: () => true }));

const navigation = { canGoBack: jest.fn(() => true), goBack: jest.fn(), navigate: jest.fn() };
const route = { key: "KitGallery", name: "KitGallery" as const, params: undefined };

function gallery(forcedScheme?: ResolvedScheme) {
  return (
    <ThemeProvider forcedScheme={forcedScheme}>
      <KitGalleryScreen navigation={navigation as never} route={route as never} />
    </ThemeProvider>
  );
}

type Screen = Awaited<ReturnType<typeof render>>;
const bg = (node: ReturnType<Screen["getByTestId"]>) =>
  Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean)).backgroundColor;

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
});

describe("<KitGalleryScreen />", () => {
  test.each([
    ["light", "en"],
    ["dark", "en"],
    ["light", "gu"],
  ] as const)("renders every section in %s / %s", async (scheme, lang) => {
    await i18n.changeLanguage(lang);
    const screen = await render(gallery(scheme));
    for (const key of [
      "type",
      "buttons",
      "chips",
      "cards",
      "notices",
      "states",
      "verdict",
      "gauges",
      "dock",
      "icons",
    ]) {
      screen.getByText(i18n.t(`kitGallery.sections.${key}`));
    }
    expect(bg(screen.getByTestId("kit-gallery"))).toBe((scheme === "dark" ? darkTheme : lightTheme).colors.canvas);
    screen.getByTestId("theme-toggle");
  });

  test("the header's theme toggle and language toggle work; presses are echoed", async () => {
    const screen = await render(gallery());
    expect(bg(screen.getByTestId("kit-gallery"))).toBe(lightTheme.colors.canvas);
    await fireEvent.press(screen.getAllByTestId("theme-toggle")[0]);
    expect(bg(screen.getByTestId("kit-gallery"))).toBe(darkTheme.colors.canvas);

    await fireEvent.press(screen.getAllByLabelText("ગુજરાતી")[0]);
    screen.getByText(i18n.t("kitGallery.title"));
    expect(i18n.language).toBe("gu");

    await fireEvent.press(screen.getAllByLabelText(i18n.t("kitGallery.sample.save"))[0]);
    screen.getByText(i18n.t("kitGallery.labels.lastPressed", { what: i18n.t("kitGallery.labels.primary") }));

    await fireEvent.press(screen.getAllByLabelText(i18n.t("common.back"))[0]);
    expect(navigation.goBack).toHaveBeenCalled();
  });
});
