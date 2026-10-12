import React from "react";
import { Text, TextProps } from "react-native";
import { useAppTheme } from "../../theme/ThemeProvider";
import type { AppTheme, ThemeColors } from "../../theme/theme";

export type TextVariant = keyof AppTheme["typography"];
export type TextColor = Extract<
  keyof ThemeColors,
  | "ink"
  | "inkSecondary"
  | "inkMuted"
  | "inkInverse"
  | "accent"
  | "accentInk"
  | "success"
  | "warning"
  | "danger"
  | "info"
>;

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: TextColor;
  /** Centre the text. */
  center?: boolean;
  /** Override the colour with any theme-derived value (for tone inks). */
  colorValue?: string;
}

/** The only text component in screens. Variant = size/weight from the type scale, colour = semantic. */
export default function AppText({ variant = "body", color = "ink", center, colorValue, style, ...rest }: AppTextProps) {
  const theme = useAppTheme();
  return (
    <Text
      {...rest}
      style={[
        theme.typography[variant],
        { color: colorValue ?? theme.colors[color] },
        center && { textAlign: "center" as const },
        style,
      ]}
    />
  );
}
