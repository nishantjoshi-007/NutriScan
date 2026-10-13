import React from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useIsOnline } from "../../network/NetworkProvider";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { Icon } from "./Icon";

const useStyles = makeStyles((t) => ({
  wrap: { paddingHorizontal: t.spacing.lg, paddingTop: 6, paddingBottom: t.spacing.sm },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: t.spacing.md,
    paddingHorizontal: 14,
    borderRadius: t.radii.card,
    backgroundColor: t.colors.unknownSoft,
  },
  icon: { marginTop: 1 },
  text: { flex: 1, gap: 2 },
}));

export interface OfflineBannerProps {
  /** Extra top padding when the banner sits under the status bar (screens without a safe top). */
  topInset?: number;
  testID?: string;
}

/**
 * Shown by <Screen /> whenever the device is offline; says what still works. The neutral notice
 * strip from home-states.html (connection is not a safety state, so no caution colour).
 */
export default function OfflineBanner({ topInset = 0, testID = "offline-banner" }: OfflineBannerProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  if (online) return null;
  return (
    <View style={[styles.wrap, topInset ? { paddingTop: topInset + 6 } : null]}>
      <View style={styles.notice} accessible accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
        <Icon name="offline" size={22} color={theme.colors.unknown} style={styles.icon} />
        <View style={styles.text}>
          <AppText variant="label">{t("common.offline")}</AppText>
          <AppText variant="bodySmall">{t("common.offlineHint")}</AppText>
        </View>
      </View>
    </View>
  );
}
