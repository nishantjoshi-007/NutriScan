import React from "react";
import { View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import { useIsOnline } from "../../network/NetworkProvider";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";

const useStyles = makeStyles((t) => ({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    paddingVertical: t.spacing.sm,
    backgroundColor: t.colors.warningSoft,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.warning,
  },
  text: { flex: 1, gap: 2 },
}));

export interface OfflineBannerProps {
  /** Extra top padding when the banner sits under the status bar (screens without a safe top). */
  topInset?: number;
  testID?: string;
}

/** Shown by <Screen /> whenever the device is offline; says what still works. */
export default function OfflineBanner({ topInset = 0, testID = "offline-banner" }: OfflineBannerProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  if (online) return null;
  return (
    <View
      style={[styles.bar, topInset ? { paddingTop: topInset + theme.spacing.sm } : null]}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      <Ionicons name="cloud-offline-outline" size={20} color={theme.colors.warningInk} />
      <View style={styles.text}>
        <AppText variant="label" colorValue={theme.colors.warningInk}>
          {t("common.offline")}
        </AppText>
        <AppText variant="tiny" colorValue={theme.colors.warningInk}>
          {t("common.offlineHint")}
        </AppText>
      </View>
    </View>
  );
}
