import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import AppText from "./ui/AppText";
import { Icon } from "./ui/Icon";

interface Props {
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  banner: { borderWidth: 1, borderRadius: t.radii.tag, padding: t.spacing.lg - 2, gap: t.spacing.xs + 2 },
  header: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
}));

/** "Not medical advice" banner (Settings). */
export default function MedicalDisclaimer({ style }: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const tone = toneColors(theme, "warning");

  return (
    <View
      style={[styles.banner, { backgroundColor: tone.bg, borderColor: tone.fg + "55" }, style]}
      accessibilityRole="text"
    >
      <View style={styles.header}>
        <Icon name="alert" size={18} color={tone.ink} />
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
