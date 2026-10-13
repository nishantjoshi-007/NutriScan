import React from "react";
import { ActivityIndicator, Pressable, PressableProps, StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import * as Haptics from "expo-haptics";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";
import { usePressFeedback } from "./press";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export interface ButtonProps extends Omit<PressableProps, "style" | "children"> {
  label: string;
  onPress?: () => void;
  /** primary = emerald fill, white text; secondary = card with a line-strong ring; ghost = text only; danger = avoid fill. */
  variant?: "primary" | "secondary" | "ghost" | "danger";
  /** sm = 44 px (DESIGN.md "small"), md = 52 px (default), lg = 56 px. */
  size?: "sm" | "md" | "lg";
  /** Kit icon (preferred). */
  symbol?: IconName;
  /** @deprecated Ionicons name; current screens still pass it until they are rebuilt. */
  icon?: IoniconName;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container width. */
  fullWidth?: boolean;
  /** A light haptic tap on press (Save, shutter). Never the only feedback. */
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: t.spacing.sm,
    borderRadius: t.radii.pill,
    minHeight: 52,
    paddingHorizontal: 22,
  },
  sm: { minHeight: HIT_TARGET, paddingHorizontal: t.spacing.lg },
  lg: { minHeight: 56, paddingHorizontal: t.spacing.xxl },
  primary: { backgroundColor: t.colors.accent },
  secondary: { backgroundColor: t.colors.surface, borderWidth: 1.5, borderColor: t.colors.borderStrong },
  ghost: { backgroundColor: "transparent", paddingHorizontal: t.spacing.md },
  danger: { backgroundColor: t.colors.danger },
  disabled: { backgroundColor: t.colors.surfaceAlt, borderWidth: 0 },
  disabledGhost: { opacity: 0.5 },
  fullWidth: { alignSelf: "stretch" },
  content: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
}));

/** Pill button (DESIGN.md "Buttons"). Disabled = sage fill with muted text, never just faded colour. */
export default function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  symbol,
  icon,
  loading = false,
  disabled = false,
  fullWidth = false,
  haptic = false,
  style,
  ...rest
}: ButtonProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const isDisabled = disabled || loading;
  const c = theme.colors;
  const fg = disabled
    ? c.inkMuted
    : variant === "primary"
      ? c.onAccent
      : variant === "danger"
        ? c.onDanger
        : variant === "ghost"
          ? c.accentInk
          : c.ink;
  const iconSize = size === "sm" ? 20 : 22;

  const handlePress = () => {
    if (haptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onPress?.();
  };

  return (
    <Pressable
      {...rest}
      onPress={handlePress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={rest.accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        size === "sm" && styles.sm,
        size === "lg" && styles.lg,
        styles[variant],
        fullWidth && styles.fullWidth,
        disabled && (variant === "ghost" ? styles.disabledGhost : styles.disabled),
        !isDisabled && press(pressed),
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <View style={styles.content}>
          {symbol ? (
            <Icon name={symbol} size={iconSize} color={fg} />
          ) : icon ? (
            <Ionicons name={icon} size={iconSize} color={fg} />
          ) : null}
          <AppText variant={size === "sm" ? "buttonSmall" : "button"} colorValue={fg} numberOfLines={1}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}
