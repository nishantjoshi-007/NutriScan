import React from "react";
import { StyleProp, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import Segmented from "./Segmented";

type Lang = "en" | "gu";

export interface LanguageToggleProps {
  /** compact = EN | ગુ pill group for top bars (`.lang`); full = English | ગુજરાતી for Settings. */
  size?: "compact" | "full";
  onChange?: (language: Lang) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Language switch. i18next persists the choice under `user-language` through its detector. */
export default function LanguageToggle({
  size = "compact",
  onChange,
  style,
  testID = "language",
}: LanguageToggleProps) {
  const { t, i18n } = useTranslation();
  const current: Lang = (i18n.resolvedLanguage ?? i18n.language ?? "en").startsWith("gu") ? "gu" : "en";
  const compact = size === "compact";
  const options = [
    {
      value: "en" as const,
      label: compact ? t("kit.language.enShort") : t("kit.language.enName"),
      accessibilityLabel: t("kit.language.enName"),
    },
    {
      value: "gu" as const,
      label: compact ? t("kit.language.guShort") : t("kit.language.guName"),
      accessibilityLabel: t("kit.language.guName"),
    },
  ];
  const select = (language: Lang) => {
    if (language === current) return;
    void i18n.changeLanguage(language);
    onChange?.(language);
  };
  return (
    <Segmented
      options={options}
      value={current}
      onChange={select}
      compact={compact}
      accessibilityLabel={t("kit.language.label")}
      style={style}
      testID={testID}
    />
  );
}
