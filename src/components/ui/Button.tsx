import React from "react";
import { ActivityIndicator, Pressable, PressableProps, StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export interface ButtonProps extends Omit<PressableProps, "style" | "children"> {
  label: string;
  onPress?: () => void;
  /** primary = filled accent; secondary = outlined; ghost = text only; danger = filled danger. */
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
  icon?: IoniconName;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container width. */
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: t.spacing.sm,
    borderRadius: t.radii.md,
    minHeight: HIT_TARGET,
    paddingHorizontal: t.spacing.xl,
  },
  lg: { minHeight: 56, paddingHorizontal: t.spacing.xxl },
  primary: { backgroundColor: t.colors.accent, ...t.shadows.md },
  secondary: { backgroundColor: t.colors.surface, borderWidth: 1.5, borderColor: t.colors.accent },
  ghost: { backgroundColor: "transparent", paddingHorizontal: t.spacing.md },
  danger: { backgroundColor: t.colors.danger, ...t.shadows.md },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
  fullWidth: { alignSelf: "stretch" },
}));

export default function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  icon,
  loading = false,
  disabled = false,
  fullWidth = false,
  style,
  ...rest
}: ButtonProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const isDisabled = disabled || loading;
  const fg =
    variant === "primary" || variant === "danger"
      ? theme.colors.onAccent
      : variant === "ghost"
        ? theme.colors.accentInk
        : theme.colors.accent;

  return (
    <Pressable
      {...rest}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={rest.accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        size === "lg" && styles.lg,
        styles[variant],
        fullWidth && styles.fullWidth,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          {icon ? <Ionicons name={icon} size={size === "lg" ? 22 : 18} color={fg} /> : null}
          <AppText variant={size === "lg" ? "bodyStrong" : "label"} colorValue={fg}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}
