import React, { createContext, use, useMemo } from "react";
import { StyleSheet } from "react-native";
import { AppTheme, lightTheme } from "./theme";

const ThemeContext = createContext<AppTheme>(lightTheme);

interface Props {
  /** Fixed scheme for now; Phase 9 wires the system setting and a toggle. */
  theme?: AppTheme;
  children: React.ReactNode;
}

export function ThemeProvider({ theme = lightTheme, children }: Props) {
  return <ThemeContext value={theme}>{children}</ThemeContext>;
}

/** The semantic theme for the current scheme. */
export function useAppTheme(): AppTheme {
  return use(ThemeContext);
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
