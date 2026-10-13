import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors, type Tone } from "../../theme/tones";
import { usePressFeedback } from "./press";

export interface CardProps {
  children: React.ReactNode;
  /**
   * raised = white card with the shadow scale (default); sunk = sage tile / details container;
   * dashed = estimate treatment (transparent, dashed line-strong border, no shadow); flat = white with
   * a 1.5 px line ring and no shadow (`.recent.flat`, a list card inside a sheet).
   */
  variant?: "raised" | "sunk" | "dashed" | "flat";
  /** State tint (verdict-style callouts). Overrides the variant's background; no shadow. */
  tone?: Tone;
  padding?: "none" | "sm" | "md" | "lg";
  /** @deprecated Raised cards always carry the shadow now; kept so current screens compile. */
  elevated?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  base: { borderRadius: t.radii.card, overflow: "hidden" },
  raised: { backgroundColor: t.colors.surface, ...t.shadows.card },
  sunk: { backgroundColor: t.colors.surfaceAlt },
  dashed: { backgroundColor: "transparent", borderWidth: 2, borderStyle: "dashed", borderColor: t.colors.borderStrong },
  flat: { backgroundColor: t.colors.surface, borderWidth: 1.5, borderColor: t.colors.border },
  none: { padding: 0 },
  sm: { padding: t.spacing.md },
  md: { padding: 14 },
  lg: { padding: t.spacing.lg },
}));

/** Container, 22 px (DESIGN.md "Shape"). Use `tone` for state callouts instead of ad-hoc tinted boxes. */
export default function Card({
  children,
  variant = "raised",
  tone,
  padding = "md",
  onPress,
  accessibilityLabel,
  style,
  testID,
}: CardProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  // A tinted card is flat: the tint carries it, the shadow scale is for raised white cards.
  const surface = tone ? { backgroundColor: toneColors(theme, tone).bg } : styles[variant];
  const content = [styles.base, surface, styles[padding], style];

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        style={({ pressed }) => [content, press(pressed)]}
      >
        {children}
      </Pressable>
    );
  }
  // A labelled static card is one accessibility node (stat tiles); unlabelled cards stay transparent.
  return (
    <View
      style={content}
      testID={testID}
      accessible={accessibilityLabel ? true : undefined}
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </View>
  );
}
