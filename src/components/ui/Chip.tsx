import React from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export interface ChipProps {
  label: string;
  onPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  icon?: IoniconName;
  size?: "sm" | "md";
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.xs,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
    paddingHorizontal: t.spacing.lg,
    paddingVertical: t.spacing.sm + 2,
    minHeight: 40,
  },
  sm: { paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.xs + 2, minHeight: 32 },
  selected: { backgroundColor: t.colors.accentSoft, borderColor: t.colors.accent },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
}));

/** Selectable pill: quick suggestions, filters, quick weights, pickers. */
export default function Chip({ label, onPress, selected, disabled, icon, size = "md", style, testID }: ChipProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const fg = selected ? theme.colors.accentInk : theme.colors.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        size === "sm" && styles.sm,
        selected && styles.selected,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {icon ? (
        <Ionicons name={icon} size={size === "sm" ? 14 : 16} color={selected ? theme.colors.accent : fg} />
      ) : null}
      <AppText variant={size === "sm" ? "tiny" : "label"} colorValue={fg}>
        {label}
      </AppText>
    </Pressable>
  );
}
