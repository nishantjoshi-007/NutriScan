import React from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import { Icon, type IconName } from "./Icon";
import { usePressFeedback } from "./press";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

interface BaseProps {
  /** Required: icon-only controls must be named for screen readers. */
  accessibilityLabel: string;
  onPress?: () => void;
  size?: number;
  /** plain = no background; surface = round sage button (`.icon-btn`); overlay = translucent on images. */
  variant?: "plain" | "surface" | "overlay";
  color?: string;
  disabled?: boolean;
  /** Toggle buttons (theme): reported as a switch with its checked state. */
  checked?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Pass `symbol` (kit icon) or the deprecated `icon` (Ionicons name); one of them is required. */
export type IconButtonProps = BaseProps &
  ({ symbol: IconName; icon?: undefined } | { icon: IoniconName; symbol?: undefined });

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
  disabled: { opacity: 0.4 },
}));

export default function IconButton({
  icon,
  symbol,
  accessibilityLabel,
  onPress,
  size = 24,
  variant = "plain",
  color,
  disabled,
  checked,
  style,
  testID,
}: IconButtonProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const tint = color ?? (variant === "overlay" ? theme.colors.inkInverse : theme.colors.ink);
  const isToggle = checked !== undefined;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={isToggle ? "switch" : "button"}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={isToggle ? { disabled: !!disabled, checked } : { disabled: !!disabled }}
      hitSlop={4}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        variant === "surface" && styles.surface,
        variant === "overlay" && styles.overlay,
        !disabled && press(pressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      {symbol ? <Icon name={symbol} size={size} color={tint} /> : <Ionicons name={icon} size={size} color={tint} />}
    </Pressable>
  );
}
