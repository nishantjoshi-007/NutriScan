import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors, type Tone } from "../../theme/tones";
import AppText from "./AppText";
import Button from "./Button";
import { Icon, type IconName } from "./Icon";
import IconButton from "./IconButton";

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
  /** Small inline actions (retry, switch to manual, open settings). First one is emphasised. */
  actions?: { label: string; onPress: () => void }[];
  /**
   * done = the in-place success strip (`.notice.done`): sage, a check in the accent ink, the one
   * action (Undo) at the end of the line instead of under it. Not a safety state, so no state colour.
   */
  variant?: "default" | "done";
  /** Adds a Dismiss control (a close button on the done strip, a ghost button after the actions). */
  onDismiss?: () => void;
  /** Spoken and visible name of the Dismiss control. */
  dismissLabel?: string;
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
  done: {
    alignItems: "center",
    backgroundColor: t.colors.surfaceAlt,
    paddingVertical: t.spacing.sm,
    paddingRight: t.spacing.sm,
  },
  doneIcon: { marginTop: 0 },
}));

/**
 * Inline notice (kit `.notice` + tone): icon, optional title in the tone colour, message in ink.
 * A one-line warning / danger / success notice carries the tone colour on the message itself
 * (`.notice.warn`). Replaces `Alert.alert` for non-blocking problems.
 */
export default function Notice({
  message,
  title,
  tone = "info",
  symbol,
  actions,
  variant = "default",
  onDismiss,
  dismissLabel,
  style,
  testID,
}: NoticeProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const dismissName = dismissLabel ?? t("common.close");
  if (variant === "done") {
    const action = actions?.[0];
    return (
      <View style={[styles.box, styles.done, style]} testID={testID}>
        <Icon name={symbol ?? "check"} size={22} color={theme.colors.accentInk} style={styles.doneIcon} />
        <View style={styles.body} accessible accessibilityRole="text" accessibilityLiveRegion="polite">
          <AppText variant="bodySmall">{message}</AppText>
        </View>
        {action ? <Button label={action.label} onPress={action.onPress} size="sm" variant="secondary" /> : null}
        {onDismiss ? (
          <IconButton
            symbol="close"
            accessibilityLabel={dismissName}
            onPress={onDismiss}
            testID={`${testID}-dismiss`}
          />
        ) : null}
      </View>
    );
  }
  const colors = toneColors(theme, tone);
  const isAlert = tone === "danger" || tone === "warning";
  const stateTone = tone === "warning" || tone === "danger" || tone === "success";
  const messageColor = !title && stateTone ? colors.ink : theme.colors.ink;
  return (
    <View style={[styles.box, { backgroundColor: colors.bg }, style]} testID={testID}>
      <Icon name={symbol ?? DEFAULT_SYMBOL[tone]} size={22} color={colors.fg} style={styles.icon} />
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
        {(actions && actions.length > 0) || onDismiss ? (
          <View style={styles.actions}>
            {(actions ?? []).map((action, index) => (
              <Button
                key={action.label}
                label={action.label}
                onPress={action.onPress}
                size="sm"
                variant={index === 0 ? "secondary" : "ghost"}
              />
            ))}
            {onDismiss ? (
              <Button label={dismissName} onPress={onDismiss} size="sm" variant="ghost" testID={`${testID}-dismiss`} />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
