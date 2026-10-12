import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import AppText from "./ui/AppText";

interface Props {
  style?: StyleProp<ViewStyle>;
  /** "banner" is the full card with title; "compact" is a single muted line for list screens. */
  variant?: "banner" | "compact";
}

const useStyles = makeStyles((t) => ({
  banner: { borderWidth: 1, borderRadius: t.radii.md, padding: t.spacing.lg - 2, gap: t.spacing.xs + 2 },
  header: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
  compact: { flexDirection: "row", alignItems: "center", gap: t.spacing.xs + 2, paddingVertical: t.spacing.xs + 2 },
}));

/** Shown wherever AI-derived nutrition or safety information is displayed. */
export default function MedicalDisclaimer({ style, variant = "banner" }: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const tone = toneColors(theme, "warning");

  if (variant === "compact") {
    return (
      <View style={[styles.compact, style]} accessibilityRole="text">
        <Ionicons name="information-circle-outline" size={14} color={theme.colors.inkSecondary} />
        <AppText variant="tiny" color="inkSecondary">
          {t("safety.disclaimerTitle")}
        </AppText>
      </View>
    );
  }

  return (
    <View
      style={[styles.banner, { backgroundColor: tone.bg, borderColor: tone.fg + "55" }, style]}
      accessibilityRole="text"
    >
      <View style={styles.header}>
        <Ionicons name="medical-outline" size={18} color={tone.ink} />
        <AppText variant="label" colorValue={tone.ink}>
          {t("safety.disclaimerTitle")}
        </AppText>
      </View>
      <AppText variant="caption" colorValue={tone.ink}>
        {t("safety.disclaimerBody")}
      </AppText>
    </View>
  );
}
