import React from "react";
import { AccessibilityInfo, Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import * as SplashScreen from "expo-splash-screen";
import "../../i18n/i18n";
import { ThemeProvider } from "../../theme/ThemeProvider";
import { SplashGate } from "../SplashGate";
import { RING_DASH, SPLASH_MOTION, SPLASH_TOTAL, segmentEnd } from "../motion";

jest.mock("expo-splash-screen", () => ({
  hide: jest.fn(),
  hideAsync: jest.fn(() => Promise.resolve()),
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
  setOptions: jest.fn(),
}));

// Reanimated's SVG mock ("Testing with Jest" > "Testing react-native-svg"): host elements carry
// `jestAnimatedProps`, so animated SVG props can be read. Its module has no default export; Svg is it.
jest.mock("react-native-svg", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot use imports
  const svg = require("react-native-reanimated/lib/module/mock-svg");
  return { ...svg, default: svg.Svg };
});

const hide = SplashScreen.hide as jest.Mock;

function Tree({ ready }: { ready: boolean }) {
  return (
    <ThemeProvider forcedScheme="light">
      <SplashGate ready={ready}>
        <Text>Home</Text>
      </SplashGate>
    </ThemeProvider>
  );
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** Home is mounted under the splash but hidden from accessibility (and so from default queries). */
const homeVisible = () => screen.queryByText("Home") !== null;
const homeMounted = () => screen.queryByText("Home", { includeHiddenElements: true }) !== null;
const splashLayer = () => screen.queryByTestId("splash-layer", { includeHiddenElements: true });

beforeEach(() => {
  jest.useFakeTimers();
  hide.mockClear();
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("SplashGate", () => {
  test("not ready: the splash layer covers a mounted Home and the native splash stays", async () => {
    await render(<Tree ready={false} />);
    await advance(5000);
    expect(splashLayer()).not.toBeNull();
    expect(homeMounted()).toBe(true);
    expect(homeVisible()).toBe(false);
    expect(hide).not.toHaveBeenCalled();
  });

  test("ready: hides the native splash once, plays the sequence, then reveals Home", async () => {
    const view = await render(<Tree ready={false} />);
    // Holding: the full mark, as on the native splash.
    expect(screen.getByTestId("splash-layer", { includeHiddenElements: true })).toBeTruthy();

    await view.rerender(<Tree ready />);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(splashLayer()).not.toBeNull();

    await advance(segmentEnd(SPLASH_MOTION.wordmark));
    expect(splashLayer()).not.toBeNull();
    expect(homeVisible()).toBe(false);

    // Still covering just before the hand-off fade ends.
    await advance(SPLASH_TOTAL - segmentEnd(SPLASH_MOTION.wordmark) - 50);
    expect(splashLayer()).not.toBeNull();

    await advance(100);
    expect(splashLayer()).toBeNull();
    expect(homeVisible()).toBe(true);

    // Re-renders after the hand-off never hide again or bring the splash back.
    await view.rerender(<Tree ready />);
    await advance(2000);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(splashLayer()).toBeNull();
  });

  test("held, the mark is whole (as on the native splash); the ring then redraws from blank", async () => {
    const view = await render(<Tree ready={false} />);
    const ringOffset = () => {
      const ring = screen.getByTestId("splash-ring", { includeHiddenElements: true });
      return (ring.props.jestAnimatedProps?.value ?? ring.props).strokeDashoffset as number;
    };
    expect(ringOffset()).toBe(0);
    await view.rerender(<Tree ready />);
    await advance(16);
    expect(ringOffset()).toBeGreaterThan(RING_DASH * 0.5);
    await advance(segmentEnd(SPLASH_MOTION.ring) + 50);
    expect(ringOffset()).toBeCloseTo(0, 3);
  });

  test("reduced motion: hides the native splash and shows Home at once, with no sequence", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const view = await render(<Tree ready={false} />);
    await advance(0); // let ThemeProvider read the setting
    expect(splashLayer()).not.toBeNull();

    await view.rerender(<Tree ready />);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(splashLayer()).toBeNull();
    expect(homeVisible()).toBe(true);
  });

  test("unmounting mid-sequence cancels cleanly", async () => {
    const error = jest.spyOn(console, "error");
    const view = await render(<Tree ready={false} />);
    await view.rerender(<Tree ready />);
    await advance(SPLASH_MOTION.leaf.delay + 100);
    expect(splashLayer()).not.toBeNull();
    await act(async () => {
      view.unmount();
    });
    await advance(SPLASH_TOTAL + 1000);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });
});
