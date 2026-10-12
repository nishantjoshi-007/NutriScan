import React from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles } from "../theme/ThemeProvider";
import { HIT_TARGET } from "../theme/tokens";
import { Chip } from "./ui";
import type { LanguageSwitcherProps } from "../types/components";

const LANGUAGES = [
  { code: "en", labelKey: "language.shortEn" },
  { code: "gu", labelKey: "language.shortGu" },
] as const;

const useStyles = makeStyles((t) => ({
  row: { flexDirection: "row", gap: t.spacing.xs },
  chip: { minHeight: HIT_TARGET },
}));

/** EN / GU toggle built from two selectable chips. */
export default function LanguageSwitcher({ style, onLanguageChange }: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation();
  const styles = useStyles();

  const setLanguage = (language: string) => {
    if (i18n.language === language) return;
    void i18n.changeLanguage(language);
    onLanguageChange?.(language);
  };

  return (
    <View style={[styles.row, style]} accessibilityRole="radiogroup" accessibilityLabel={t("language.changeLanguage")}>
      {LANGUAGES.map((lang) => (
        <Chip
          key={lang.code}
          label={t(lang.labelKey)}
          selected={i18n.language === lang.code}
          onPress={() => setLanguage(lang.code)}
          style={styles.chip}
          testID={`language-${lang.code}`}
        />
      ))}
    </View>
  );
}
