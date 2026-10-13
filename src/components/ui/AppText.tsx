import React from "react";
import { Text, TextProps } from "react-native";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../theme/ThemeProvider";
import { gujaratiTypography, typography, type TypeVariant } from "../../theme/tokens";
import type { ThemeColors } from "../../theme/theme";

export type TextVariant = TypeVariant;
export type TextColor = Extract<
  keyof ThemeColors,
  | "ink"
  | "inkSecondary"
  | "inkMuted"
  | "inkInverse"
  | "onInk"
  | "accent"
  | "accentInk"
  | "onAccent"
  | "success"
  | "warning"
  | "warningInk"
  | "danger"
  | "info"
  | "unknown"
  | "onDock"
>;

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: TextColor;
  /** Centre the text. */
  center?: boolean;
  /** Override the colour with any theme-derived value (for tone inks). */
  colorValue?: string;
  /**
   * Force a Latin face even in Gujarati (codes, units, the "≈" sign). Numeric variants
   * (headline, gaugeValue, numeric) are always Latin with tabular figures.
   */
  latin?: boolean;
}

/** True when the active language is Gujarati (switches the face to Noto Sans Gujarati). */
export function useIsGujarati(): boolean {
  const { i18n } = useTranslation();
  return (i18n.resolvedLanguage ?? i18n.language ?? "en").startsWith("gu");
}

/**
 * The only text component in screens. Variant = role from the DESIGN.md type scale; colour =
 * semantic. In Gujarati the face becomes Noto Sans Gujarati with tracking 0 and leading × 1.25.
 */
export default function AppText({
  variant = "body",
  color = "ink",
  center,
  colorValue,
  latin,
  style,
  ...rest
}: AppTextProps) {
  const theme = useAppTheme();
  const gujarati = useIsGujarati();
  const scale = gujarati && !latin ? gujaratiTypography : typography;
  return (
    <Text
      {...rest}
      style={[
        scale[variant],
        { color: colorValue ?? theme.colors[color] },
        center && { textAlign: "center" as const },
        style,
      ]}
    />
  );
}
