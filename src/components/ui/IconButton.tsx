import React from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export interface IconButtonProps {
  icon: IoniconName;
  /** Required: icon-only controls must be named for screen readers. */
  accessibilityLabel: string;
  onPress?: () => void;
  size?: number;
  /** plain = no background; surface = circular surface chip; overlay = translucent on images. */
  variant?: "plain" | "surface" | "overlay";
  color?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  base: {
    width: HIT_TARGET,
    height: HIT_TARGET,
    borderRadius: t.radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  surface: { backgroundColor: t.colors.surfaceAlt },
  overlay: { backgroundColor: t.colors.overlay },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
}));

export default function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  size = 24,
  variant = "plain",
  color,
  disabled,
  style,
  testID,
}: IconButtonProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const tint = color ?? (variant === "overlay" ? theme.colors.inkInverse : theme.colors.ink);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={4}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        variant === "surface" && styles.surface,
        variant === "overlay" && styles.overlay,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Ionicons name={icon} size={size} color={tint} />
    </Pressable>
  );
}
