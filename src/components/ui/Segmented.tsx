import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import { usePressFeedback } from "./press";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Second line in a tall segment (grams under a katori size). */
  sublabel?: string;
  /** Spoken label when the visible one is short ("ગુ" → "ગુજરાતી"). */
  accessibilityLabel?: string;
}

export interface SegmentedProps<T extends string> {
  options: readonly SegmentOption<T>[];
  /** Selected value; null selects nothing (portion not chosen yet). */
  value: T | null;
  onChange: (value: T) => void;
  /** Group label read before the options ("Portion", "Theme"). */
  accessibilityLabel: string;
  /** 64 px segments with a number and a caption (`.seg.tall`). */
  tall?: boolean;
  /** Compact pill group for top bars (`.lang`): 44 px track, 38 px pills, sized to content. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Compact pills are 38 px tall; 3 px each side makes the touch target 44. */
export const COMPACT_HIT_SLOP = { top: 3, bottom: 3, left: 0, right: 0 } as const;

const useStyles = makeStyles((t) => ({
  track: {
    flexDirection: "row",
    backgroundColor: t.colors.surfaceAlt,
    borderRadius: t.radii.pill,
    padding: 4,
    gap: 2,
  },
  compactTrack: { padding: 3, height: HIT_TARGET, alignSelf: "flex-start" },
  seg: {
    flex: 1,
    height: HIT_TARGET,
    borderRadius: t.radii.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  compactSeg: { flex: 0, minWidth: HIT_TARGET, height: 38, paddingHorizontal: 10 },
  tall: { height: 64 },
  selected: { backgroundColor: t.colors.ink },
}));

/**
 * Pill segmented control (`.seg`): sage track, selected = ink fill with screen-coloured text.
 * Each option is a button reporting `selected`, so state is spoken, not only filled.
 */
export default function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  tall,
  compact,
  style,
  testID,
}: SegmentedProps<T>) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  return (
    <View
      style={[styles.track, compact && styles.compactTrack, style]}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const fg = selected ? theme.colors.onInk : theme.colors.inkSecondary;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected }}
            testID={testID ? `${testID}-${option.value}` : undefined}
            hitSlop={compact ? COMPACT_HIT_SLOP : undefined}
            style={({ pressed }) => [
              styles.seg,
              compact && styles.compactSeg,
              tall && styles.tall,
              selected && styles.selected,
              press(pressed),
            ]}
          >
            <AppText variant={tall ? "section" : "label"} colorValue={fg} numberOfLines={1}>
              {option.label}
            </AppText>
            {tall && option.sublabel ? (
              <AppText
                variant="small"
                colorValue={selected ? theme.colors.onInk : theme.colors.inkMuted}
                numberOfLines={1}
              >
                {option.sublabel}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
