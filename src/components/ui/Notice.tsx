import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors, type Tone } from "../../theme/tones";
import AppText from "./AppText";
import Button from "./Button";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const DEFAULT_ICON: Record<Tone, IoniconName> = {
  neutral: "information-circle-outline",
  accent: "information-circle-outline",
  success: "checkmark-circle-outline",
  warning: "alert-circle-outline",
  danger: "alert-circle-outline",
  info: "information-circle-outline",
};

export interface NoticeProps {
  message: string;
  title?: string;
  tone?: Tone;
  icon?: IoniconName;
  /** Small inline actions (retry, switch to manual, open settings). First one is emphasised. */
  actions?: { label: string; onPress: () => void }[];
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  box: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: t.spacing.md,
    borderRadius: t.radii.md,
    borderWidth: 1,
    padding: t.spacing.md,
  },
  body: { flex: 1, gap: t.spacing.xxs },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm, marginTop: t.spacing.sm },
}));

/**
 * Inline notice: a toned box with an icon, text and optional actions. Replaces `Alert.alert` for
 * non-blocking problems (offline, a secondary save that failed, an estimate that did not arrive).
 */
export default function Notice({ message, title, tone = "info", icon, actions, style, testID }: NoticeProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const colors = toneColors(theme, tone);
  const isAlert = tone === "danger" || tone === "warning";
  return (
    <View style={[styles.box, { backgroundColor: colors.bg, borderColor: colors.fg }, style]} testID={testID}>
      <Ionicons name={icon ?? DEFAULT_ICON[tone]} size={20} color={colors.fg} />
      <View style={styles.body}>
        {/* The text is one announced node; the actions stay separately focusable. */}
        <View accessible accessibilityRole={isAlert ? "alert" : "text"} accessibilityLiveRegion="polite">
          {title ? (
            <AppText variant="label" colorValue={colors.ink}>
              {title}
            </AppText>
          ) : null}
          <AppText variant="caption" colorValue={colors.ink}>
            {message}
          </AppText>
        </View>
        {actions && actions.length > 0 ? (
          <View style={styles.actions}>
            {actions.map((action, index) => (
              <Button
                key={action.label}
                label={action.label}
                onPress={action.onPress}
                variant={index === 0 ? "secondary" : "ghost"}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
