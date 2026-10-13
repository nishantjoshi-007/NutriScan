import React, { createContext, use, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Appearance, StyleSheet, useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SystemUI from "expo-system-ui";
import { logger } from "../utils/logger";
import { AppTheme, lightTheme, themeFor } from "./theme";

/** What the user picked: follow the phone, or force one scheme. */
export type ThemeMode = "system" | "light" | "dark";
export type ResolvedScheme = "light" | "dark";

/** Plain AsyncStorage value (like `user-language`), not a versioned envelope. */
export const THEME_STORAGE_KEY = "@NutriScan:Theme";

const MODES: readonly ThemeMode[] = ["system", "light", "dark"];

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

/** Pure resolution, exported for tests: a forced mode wins, otherwise the system scheme (light if unknown). */
export function resolveScheme(mode: ThemeMode, system: string | null | undefined): ResolvedScheme {
  if (mode !== "system") return mode;
  return system === "dark" ? "dark" : "light";
}

export interface ThemeModeValue {
  mode: ThemeMode;
  resolved: ResolvedScheme;
  setMode: (mode: ThemeMode) => void;
  /**
   * True once the stored mode has been read (or the read failed, or the scheme is forced), so the
   * first frame after the splash is already in the right scheme. The splash gate waits for it.
   */
  hydrated: boolean;
}

const ThemeContext = createContext<AppTheme>(lightTheme);
const ThemeModeContext = createContext<ThemeModeValue>({
  mode: "system",
  resolved: "light",
  setMode: () => {},
  hydrated: true,
});
const ReduceMotionContext = createContext(false);

/**
 * Override the scheme for native UI (pickers, sheets, status bar) at the application level.
 * "system" clears the override so `useColorScheme()` reports the phone's setting again.
 */
function applyNativeScheme(mode: ThemeMode) {
  try {
    Appearance.setColorScheme(mode === "system" ? "unspecified" : mode);
  } catch (error) {
    logger.warn("Could not apply the colour scheme:", error);
  }
}

interface Props {
  children: React.ReactNode;
  /**
   * Fix the scheme (tests, previews). Skips storage and leaves the native appearance alone;
   * `useThemeMode().setMode` still updates `mode`, but `resolved` stays forced.
   */
  forcedScheme?: ResolvedScheme;
  /** @deprecated Phase 6 API: a fixed theme object. Prefer `forcedScheme`. */
  theme?: AppTheme;
}

/**
 * Theme for the whole app: the user's mode ("system" | "light" | "dark", persisted under
 * `@NutriScan:Theme`), resolved against the phone's scheme, pushed to native UI through
 * `Appearance.setColorScheme` and to the root view through `expo-system-ui`.
 */
export function ThemeProvider({ children, forcedScheme, theme: fixedTheme }: Props) {
  const fixed = forcedScheme ?? fixedTheme?.scheme;
  const [mode, setModeState] = useState<ThemeMode>("system");
  const [loaded, setLoaded] = useState(false);
  const chosen = useRef(false);
  const system = useColorScheme();
  const [reduceMotion, setReduceMotion] = useState(false);

  // Load the stored mode once. State is set after the await, never synchronously in the effect.
  useEffect(() => {
    if (fixed) return;
    let cancelled = false;
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        // A choice made while the read was in flight wins over the stored value.
        if (cancelled || chosen.current || !isThemeMode(stored)) return;
        applyNativeScheme(stored);
        setModeState(stored);
      } catch (error) {
        logger.warn("Could not read the theme setting:", error);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fixed]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const enabled = await AccessibilityInfo.isReduceMotionEnabled();
        if (!cancelled) setReduceMotion(enabled);
      } catch {
        // Unknown: keep motion on; press feedback is a 150 ms scale, not a large movement.
      }
    })();
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  const resolved: ResolvedScheme = fixed ?? resolveScheme(mode, system);
  const hydrated = fixed !== undefined || loaded;
  const theme = fixedTheme ?? themeFor(resolved);

  // Root view background behind the navigator (visible during transitions and keyboard resize).
  useEffect(() => {
    if (fixed) return;
    SystemUI.setBackgroundColorAsync(theme.colors.canvas).catch((error: unknown) => {
      logger.warn("Could not set the root background:", error);
    });
  }, [fixed, theme]);

  const modeValue = useMemo<ThemeModeValue>(
    () => ({
      mode,
      resolved,
      setMode: (next: ThemeMode) => {
        chosen.current = true;
        if (!fixed) applyNativeScheme(next);
        setModeState(next);
        if (fixed) return;
        AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch((error: unknown) => {
          logger.warn("Could not save the theme setting:", error);
        });
      },
      hydrated,
    }),
    [mode, resolved, fixed, hydrated]
  );

  return (
    <ThemeContext value={theme}>
      <ThemeModeContext value={modeValue}>
        <ReduceMotionContext value={reduceMotion}>{children}</ReduceMotionContext>
      </ThemeModeContext>
    </ThemeContext>
  );
}

/** The semantic theme for the current scheme. */
export function useAppTheme(): AppTheme {
  return use(ThemeContext);
}

/** The user's theme mode, the scheme it resolves to, and the setter (persists the choice). */
export function useThemeMode(): ThemeModeValue {
  return use(ThemeModeContext);
}

/** True when the OS asks for reduced motion: press feedback dims instead of scaling. */
export function useReduceMotion(): boolean {
  return use(ReduceMotionContext);
}

export function makeStyles<T extends StyleSheet.NamedStyles<T>>(factory: (theme: AppTheme) => T) {
  const cache = new WeakMap<AppTheme, T>();
  return function useStyles(): T {
    const theme = useAppTheme();
    return useMemo(() => {
      const hit = cache.get(theme);
      if (hit) return hit;
      const created = StyleSheet.create(factory(theme));
      cache.set(theme, created);
      return created;
    }, [theme]);
  };
}
