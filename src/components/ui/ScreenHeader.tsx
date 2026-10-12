import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import IconButton from "./IconButton";
import Button from "./Button";

export interface ScreenHeaderProps {
  title?: string;
  /** Called by the back chevron; omit to hide the chevron (title aligns to the left slot). */
  onBack?: () => void;
  /** Right slot: a text action, an icon, or custom content. */
  action?: { label: string; onPress: () => void; tone?: "default" | "danger" } | React.ReactNode;
  rightIcon?: {
    icon: React.ComponentProps<typeof IconButton>["icon"];
    label: string;
    onPress: () => void;
    testID?: string;
  };
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: t.spacing.lg,
    paddingTop: t.spacing.lg,
    paddingBottom: t.spacing.md,
    minHeight: HIT_TARGET + t.spacing.lg,
  },
  slot: { width: HIT_TARGET, alignItems: "flex-start" },
  slotRight: { minWidth: HIT_TARGET, alignItems: "flex-end" },
  title: { flex: 1, textAlign: "center" },
}));

/** The one screen header: back chevron, centred title, one optional right action. */
export default function ScreenHeader({ title, onBack, action, rightIcon, style }: ScreenHeaderProps) {
  const { t } = useTranslation();
  const styles = useStyles();

  let right: React.ReactNode = <View style={styles.slotRight} />;
  if (rightIcon) {
    right = (
      <View style={styles.slotRight}>
        <IconButton
          icon={rightIcon.icon}
          accessibilityLabel={rightIcon.label}
          onPress={rightIcon.onPress}
          testID={rightIcon.testID}
        />
      </View>
    );
  } else if (action && typeof action === "object" && "label" in action) {
    right = (
      <View style={styles.slotRight}>
        <Button
          label={action.label}
          onPress={action.onPress}
          variant={action.tone === "danger" ? "danger" : "ghost"}
          style={action.tone === "danger" ? undefined : { paddingHorizontal: 0 }}
        />
      </View>
    );
  } else if (action) {
    right = <View style={styles.slotRight}>{action}</View>;
  }

  return (
    <View style={[styles.row, style]} accessibilityRole="header">
      <View style={styles.slot}>
        {onBack ? <IconButton icon="chevron-back" accessibilityLabel={t("common.back")} onPress={onBack} /> : null}
      </View>
      {title ? (
        <AppText variant="heading" style={styles.title} numberOfLines={1}>
          {title}
        </AppText>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      {right}
    </View>
  );
}
