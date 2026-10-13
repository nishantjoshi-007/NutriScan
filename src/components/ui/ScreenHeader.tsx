import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import IconButton from "./IconButton";
import Button from "./Button";
import { Icon, type IconName } from "./Icon";
import PersonChip from "./PersonChip";
import { usePressFeedback } from "./press";

export interface ScreenHeaderProps {
  /** Screen title, drawn under the bar in the display face (prototype `.screen-h`). */
  title?: string;
  /** One line under the title (`.screen-sub`). */
  subtitle?: string;
  /** Shows the "Back" pill; omit on root screens. */
  onBack?: () => void;
  /** Right slot: a text action or custom content (PersonChip, LanguageToggle, ThemeToggle). */
  action?: { label: string; onPress: () => void; tone?: "default" | "danger"; selected?: boolean } | React.ReactNode;
  /** Right slot: the person chip of the check flow (who the numbers are for); tap opens the switcher. */
  person?: { name: string; onPress: () => void } | null;
  /** Right slot: one round icon button with a kit icon. */
  rightIcon?: {
    symbol: IconName;
    label: string;
    onPress: () => void;
    testID?: string;
  };
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  wrap: { paddingHorizontal: t.spacing.lg, paddingTop: 6, paddingBottom: t.spacing.sm },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    minHeight: HIT_TARGET,
    paddingBottom: 4,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: HIT_TARGET,
    paddingRight: t.spacing.lg,
  },
  // Over a camera feed: no pill, light ink; a soft dark text shadow keeps the word legible on bright video.
  backOnDarkText: {
    textShadowColor: t.colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  right: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginLeft: "auto" },
  title: { marginTop: 6, marginHorizontal: 2 },
  subtitle: { marginTop: 6, marginHorizontal: 2 },
}));

/**
 * "Back" control (`.back`): plain back arrow and the word on the page colour, never an icon alone.
 * `onDark` is the camera / scanner variant: light ink with a soft text shadow, no backdrop.
 */
export function BackButton({
  onPress,
  label,
  onDark = false,
}: {
  onPress: () => void;
  label?: string;
  onDark?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const text = label ?? t("common.back");
  const ink = onDark ? theme.colors.onDock : theme.colors.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={text}
      style={({ pressed }) => [styles.back, press(pressed)]}
    >
      <Icon name="back" size={24} color={ink} />
      {/* The pill is one accessible node named by `accessibilityLabel`; the visible word is not read twice. */}
      <AppText
        variant="bodyStrong"
        colorValue={ink}
        style={onDark ? styles.backOnDarkText : undefined}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {text}
      </AppText>
    </Pressable>
  );
}

/** The one screen header: back pill and a right slot on a bar, then the screen title. */
export default function ScreenHeader({ title, subtitle, onBack, action, person, rightIcon, style }: ScreenHeaderProps) {
  const styles = useStyles();

  let right: React.ReactNode = null;
  if (person) {
    right = <PersonChip name={person.name} onPress={person.onPress} testID="person-chip" />;
  } else if (rightIcon) {
    right = (
      <IconButton
        symbol={rightIcon.symbol}
        variant="surface"
        accessibilityLabel={rightIcon.label}
        onPress={rightIcon.onPress}
        testID={rightIcon.testID}
      />
    );
  } else if (action && typeof action === "object" && "label" in action && "onPress" in action) {
    right = (
      <Button
        label={action.label}
        onPress={action.onPress}
        size="sm"
        selected={action.selected}
        variant={action.tone === "danger" ? "danger" : "secondary"}
      />
    );
  } else if (action) {
    right = action as React.ReactNode;
  }

  return (
    <View style={[styles.wrap, style]}>
      {onBack || right ? (
        <View style={styles.bar}>
          {onBack ? <BackButton onPress={onBack} /> : null}
          {right ? <View style={styles.right}>{right}</View> : null}
        </View>
      ) : null}
      {title ? (
        <AppText variant="screenTitle" accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
      ) : null}
      {subtitle ? (
        <AppText variant="label" color="inkMuted" style={styles.subtitle}>
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );
}
