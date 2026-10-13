import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors, type Tone } from "../../theme/tones";
import AppText from "./AppText";
import Button from "./Button";
import { Icon, type IconName } from "./Icon";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const DEFAULT_SYMBOL: Record<Tone, IconName> = {
  neutral: "unknown",
  info: "unknown",
  accent: "verified",
  success: "safe",
  warning: "caution",
  danger: "alert",
};

export interface NoticeProps {
  message: string;
  title?: string;
  /** info / neutral = sage-grey strip; warning = caution; danger = avoid; success = safe. */
  tone?: Tone;
  /** Kit icon; defaults per tone. */
  symbol?: IconName;
  /** @deprecated Ionicons name. */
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
    gap: 10,
    borderRadius: t.radii.card,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  icon: { marginTop: 1 },
  body: { flex: 1, gap: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm, marginTop: 10 },
}));

/**
 * Inline notice (kit `.notice` + tone): icon, optional title in the tone colour, message in ink.
 * A one-line warning / danger / success notice carries the tone colour on the message itself
 * (`.notice.warn`). Replaces `Alert.alert` for non-blocking problems.
 */
export default function Notice({ message, title, tone = "info", symbol, icon, actions, style, testID }: NoticeProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const colors = toneColors(theme, tone);
  const isAlert = tone === "danger" || tone === "warning";
  const stateTone = tone === "warning" || tone === "danger" || tone === "success";
  const messageColor = !title && stateTone ? colors.ink : theme.colors.ink;
  return (
    <View style={[styles.box, { backgroundColor: colors.bg }, style]} testID={testID}>
      {icon && !symbol ? (
        <Ionicons name={icon} size={22} color={colors.fg} style={styles.icon} />
      ) : (
        <Icon name={symbol ?? DEFAULT_SYMBOL[tone]} size={22} color={colors.fg} style={styles.icon} />
      )}
      <View style={styles.body}>
        {/* The text is one announced node; the actions stay separately focusable. */}
        <View accessible accessibilityRole={isAlert ? "alert" : "text"} accessibilityLiveRegion="polite">
          {title ? (
            <AppText variant="label" colorValue={colors.ink}>
              {title}
            </AppText>
          ) : null}
          <AppText variant={!title && stateTone ? "label" : "bodySmall"} colorValue={messageColor}>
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
                size="sm"
                variant={index === 0 ? "secondary" : "ghost"}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
