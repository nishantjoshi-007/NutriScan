import React from "react";
import { StyleProp, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { useThemeMode, type ThemeMode } from "../../theme/ThemeProvider";
import IconButton from "./IconButton";
import Segmented from "./Segmented";

export interface ThemeToggleProps {
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Round theme toggle for top bars (`.theme-toggle`): a moon in light, a sun in dark. Spoken as the
 * switch "Dark theme", on when dark. Pressing picks the other scheme explicitly (the Settings
 * picker is where "System" lives).
 */
export default function ThemeToggle({ style, testID = "theme-toggle" }: ThemeToggleProps) {
  const { t } = useTranslation();
  const { resolved, setMode } = useThemeMode();
  const dark = resolved === "dark";
  return (
    <IconButton
      symbol={dark ? "sun" : "moon"}
      variant="surface"
      accessibilityLabel={t("kit.theme.dark")}
      checked={dark}
      onPress={() => setMode(dark ? "light" : "dark")}
      style={style}
      testID={testID}
    />
  );
}

export interface ThemeModePickerProps {
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** System | Light | Dark segmented control for Settings (people.html `.seg.c3`). */
export function ThemeModePicker({ style, testID = "theme-mode" }: ThemeModePickerProps) {
  const { t } = useTranslation();
  const { mode, setMode } = useThemeMode();
  const options: { value: ThemeMode; label: string }[] = [
    { value: "system", label: t("kit.theme.system") },
    { value: "light", label: t("kit.theme.light") },
    { value: "dark", label: t("kit.theme.darkShort") },
  ];
  return (
    <Segmented
      options={options}
      value={mode}
      onChange={setMode}
      accessibilityLabel={t("kit.theme.label")}
      style={style}
      testID={testID}
    />
  );
}
