import React from "react";
import * as ReactNative from "react-native";
import { Appearance, Pressable, Text } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SystemUI from "expo-system-ui";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import {
  THEME_STORAGE_KEY,
  ThemeProvider,
  resolveScheme,
  useAppTheme,
  useThemeMode,
  type ThemeMode,
} from "../ThemeProvider";
import { darkTheme, lightTheme } from "../theme";

jest.mock("expo-system-ui", () => ({ setBackgroundColorAsync: jest.fn(() => Promise.resolve()) }));

function Probe({ next }: { next?: ThemeMode }) {
  const { mode, resolved, setMode } = useThemeMode();
  const theme = useAppTheme();
  return (
    <>
      <Text testID="state">{`${mode}/${resolved}/${theme.scheme}`}</Text>
      {next ? (
        <Pressable testID="set" onPress={() => setMode(next)}>
          <Text>set</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const state = (screen: Awaited<ReturnType<typeof render>>) => screen.getByTestId("state").props.children;

let setScheme: jest.SpyInstance;
let mockSystem: "light" | "dark" | "unspecified" = "light";

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mockSystem = "light";
  setScheme = jest.spyOn(Appearance, "setColorScheme").mockImplementation(() => {});
  jest.spyOn(ReactNative, "useColorScheme").mockImplementation(() => mockSystem);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("resolveScheme", () => {
  test.each([
    ["system", "dark", "dark"],
    ["system", "light", "light"],
    ["system", null, "light"],
    ["system", "unspecified", "light"],
    ["light", "dark", "light"],
    ["dark", "light", "dark"],
  ] as const)("%s with a %s phone → %s", (mode, system, expected) => {
    expect(resolveScheme(mode, system)).toBe(expected);
  });
});

describe("ThemeProvider", () => {
  test("defaults to system and follows the phone's scheme", async () => {
    mockSystem = "dark";
    const screen = await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    expect(state(screen)).toBe("system/dark/dark");
    await waitFor(() => expect(SystemUI.setBackgroundColorAsync).toHaveBeenCalledWith(darkTheme.colors.canvas));
  });

  test("loads the stored mode, applies it natively and paints the root background", async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, "dark");
    const screen = await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    await waitFor(() => expect(state(screen)).toBe("dark/dark/dark"));
    expect(setScheme).toHaveBeenCalledWith("dark");
    expect(SystemUI.setBackgroundColorAsync).toHaveBeenLastCalledWith(darkTheme.colors.canvas);
  });

  test("an unknown stored value is ignored (stays on system)", async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, "sepia");
    const screen = await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY));
    expect(state(screen)).toBe("system/light/light");
    expect(setScheme).not.toHaveBeenCalled();
  });

  test("setMode persists the plain value and overrides native appearance", async () => {
    const screen = await render(
      <ThemeProvider>
        <Probe next="dark" />
      </ThemeProvider>
    );
    await fireEvent.press(screen.getByTestId("set"));
    expect(state(screen)).toBe("dark/dark/dark");
    expect(setScheme).toHaveBeenLastCalledWith("dark");
    await waitFor(async () => expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe("dark"));
  });

  test("choosing system clears the native override", async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, "light");
    const screen = await render(
      <ThemeProvider>
        <Probe next="system" />
      </ThemeProvider>
    );
    await waitFor(() => expect(state(screen)).toBe("light/light/light"));
    await fireEvent.press(screen.getByTestId("set"));
    expect(setScheme).toHaveBeenLastCalledWith("unspecified");
    expect(state(screen)).toBe("system/light/light");
    await waitFor(async () => expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe("system"));
  });

  test("a forced scheme skips storage and native calls", async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, "dark");
    const screen = await render(
      <ThemeProvider forcedScheme="light">
        <Probe next="dark" />
      </ThemeProvider>
    );
    expect(state(screen)).toBe("system/light/light");
    await fireEvent.press(screen.getByTestId("set"));
    expect(state(screen)).toBe("dark/light/light");
    expect(setScheme).not.toHaveBeenCalled();
    expect(SystemUI.setBackgroundColorAsync).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(lightTheme.scheme).toBe("light");
  });

  test("hydrated turns true with the stored mode in the same render, and at once when forced", async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, "dark");
    const seen: string[] = [];
    function Hydration() {
      const { mode, hydrated } = useThemeMode();
      seen.push(`${hydrated}/${mode}`);
      return null;
    }
    await render(
      <ThemeProvider>
        <Hydration />
      </ThemeProvider>
    );
    await waitFor(() => expect(seen.at(-1)).toBe("true/dark"));
    expect(seen[0]).toBe("false/system");
    // Never "hydrated" with the default mode: the splash must not lift onto the wrong scheme.
    expect(seen).not.toContain("true/system");

    seen.length = 0;
    await render(
      <ThemeProvider forcedScheme="dark">
        <Hydration />
      </ThemeProvider>
    );
    expect(seen[0]).toBe("true/system");
  });

  test("hydrated turns true when the stored read fails", async () => {
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
    jest.spyOn(console, "warn").mockImplementation(() => {}); // logger.warn is expected here
    function Hydration() {
      return <Text testID="hydrated">{String(useThemeMode().hydrated)}</Text>;
    }
    const screen = await render(
      <ThemeProvider>
        <Hydration />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.getByTestId("hydrated").props.children).toBe("true"));
  });
});
