import React from "react";
import { Text, TextProps } from "react-native";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../theme/ThemeProvider";
import { NUMERIC_VARIANTS, gujaratiTypography, typography, type TypeVariant } from "../../theme/tokens";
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

/** The app language ("en" | "gu") from an i18next language tag; anything that is not Gujarati is English. */
export function appLanguage(language: string | undefined): "en" | "gu" {
  return (language ?? "en").startsWith("gu") ? "gu" : "en";
}

/** The active app language, for services and data that come in both languages. */
export function useAppLanguage(): "en" | "gu" {
  const { i18n } = useTranslation();
  return appLanguage(i18n.resolvedLanguage ?? i18n.language);
}

/** True when the active language is Gujarati (switches the face to Noto Sans Gujarati). */
export function useIsGujarati(): boolean {
  return useAppLanguage() === "gu";
}

/** A run of digits with its separators ("1,420", "80.5", "7:30"). */
const DIGIT_RUN = /(\d[\d,.:]*)/;

/**
 * Gujarati text with numbers in it ("4 જણ માટે", "80 g માં"): each digit run becomes a nested Latin
 * run, so numbers always draw in the Latin face (DESIGN.md "Type", D-051) and the words around them
 * keep Noto Sans Gujarati. Only plain string / number children are split.
 */
function withLatinDigits(children: React.ReactNode, variant: TextVariant): React.ReactNode {
  const { fontFamily, fontWeight } = typography[variant];
  const latinRun = { fontFamily, fontWeight };
  const split = (text: string, key: string): React.ReactNode => {
    if (!DIGIT_RUN.test(text)) return text;
    return text.split(DIGIT_RUN).map((part, i) =>
      i % 2 === 1 ? (
        <Text key={`${key}-${i}`} style={latinRun}>
          {part}
        </Text>
      ) : (
        part
      )
    );
  };
  if (typeof children === "string" || typeof children === "number") return split(String(children), "n");
  if (!Array.isArray(children)) return children;
  return children.map((child, i) =>
    typeof child === "string" || typeof child === "number" ? split(String(child), `n${i}`) : child
  );
}

/**
 * The only text component in screens. Variant = role from the DESIGN.md type scale; colour =
 * semantic. In Gujarati the face becomes Noto Sans Gujarati with tracking 0 and leading × 1.25, and
 * the digits inside a sentence stay in the Latin face.
 */
export default function AppText({
  variant = "body",
  color = "ink",
  center,
  colorValue,
  latin,
  style,
  children,
  ...rest
}: AppTextProps) {
  const theme = useAppTheme();
  const gujarati = useIsGujarati();
  const gujaratiFace = gujarati && !latin;
  const scale = gujaratiFace ? gujaratiTypography : typography;
  const numeric = NUMERIC_VARIANTS.includes(variant);
  return (
    <Text
      {...rest}
      style={[
        scale[variant],
        { color: colorValue ?? theme.colors[color] },
        center && { textAlign: "center" as const },
        style,
      ]}
    >
      {gujaratiFace && !numeric ? withLatinDigits(children, variant) : children}
    </Text>
  );
}
