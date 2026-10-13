import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { makeStyles } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";

export interface ToggleProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** Required: what the switch turns on ("Morning tablets"). Pair with a visible "Off" word nearby. */
  accessibilityLabel: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  hit: { width: 56, height: HIT_TARGET, alignItems: "center", justifyContent: "center", borderRadius: t.radii.pill },
  track: {
    width: 52,
    height: 32,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.borderStrong,
    backgroundColor: t.colors.track,
  },
  trackOn: { backgroundColor: t.colors.accent, borderColor: t.colors.accent },
  knob: {
    position: "absolute",
    top: 6,
    left: 6,
    width: 16,
    height: 16,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.inkMuted,
  },
  knobOn: { top: 1, left: 21, width: 26, height: 26, backgroundColor: t.colors.onAccent },
  disabled: { opacity: 0.5 },
}));

/**
 * Switch (reminders.html `.switch`): off = small grey knob on the track, on = large knob on the
 * primary fill. Size and position change with the state, so it never relies on colour alone.
 */
export default function Toggle({ value, onValueChange, accessibilityLabel, disabled, style, testID }: ToggleProps) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      testID={testID}
      style={[styles.hit, disabled && styles.disabled, style]}
    >
      <View style={[styles.track, value && styles.trackOn]}>
        <View style={[styles.knob, value && styles.knobOn]} />
      </View>
    </Pressable>
  );
}
