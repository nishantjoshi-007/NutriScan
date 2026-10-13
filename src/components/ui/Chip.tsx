import React from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";
import { usePressFeedback } from "./press";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export interface ChipProps {
  label: string;
  onPress?: () => void;
  /** Selected = ink fill with screen-coloured text, like a selected segment. */
  selected?: boolean;
  disabled?: boolean;
  /** Kit icon (preferred). */
  symbol?: IconName;
  /** @deprecated Ionicons name. */
  icon?: IoniconName;
  /** md = 44 px; sm = 36 px with a hit slop that keeps the target at 44. */
  size?: "sm" | "md";
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surfaceAlt,
    paddingHorizontal: t.spacing.lg,
    minHeight: HIT_TARGET,
  },
  sm: { paddingHorizontal: t.spacing.md, minHeight: 36 },
  selected: { backgroundColor: t.colors.ink },
  disabled: { opacity: 0.5 },
}));

/** Selectable pill: quick suggestions, filters, quick weights. */
export default function Chip({
  label,
  onPress,
  selected,
  disabled,
  symbol,
  icon,
  size = "md",
  style,
  testID,
}: ChipProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const fg = selected ? theme.colors.onInk : theme.colors.inkSecondary;
  const iconSize = size === "sm" ? 16 : 18;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      accessibilityLabel={label}
      hitSlop={size === "sm" ? 4 : undefined}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        size === "sm" && styles.sm,
        selected && styles.selected,
        !disabled && press(pressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      {symbol ? (
        <Icon name={symbol} size={iconSize} color={fg} />
      ) : icon ? (
        <Ionicons name={icon} size={iconSize} color={fg} />
      ) : null}
      <AppText variant="label" colorValue={fg}>
        {label}
      </AppText>
    </Pressable>
  );
}
