import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors, type Tone } from "../../theme/tones";

export interface CardProps {
  children: React.ReactNode;
  /** Tinted information box (soft background, matching border). Default is a plain surface card. */
  tone?: Tone;
  padding?: "none" | "sm" | "md" | "lg";
  elevated?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  base: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border,
    overflow: "hidden",
  },
  none: { padding: 0 },
  sm: { padding: t.spacing.md },
  md: { padding: t.spacing.lg },
  lg: { padding: t.spacing.xl },
  elevated: t.shadows.sm,
  pressed: { opacity: 0.9 },
}));

/** Surface container. Use `tone` for callouts (tips, warnings) instead of ad-hoc tinted boxes. */
export default function Card({
  children,
  tone,
  padding = "md",
  elevated,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: CardProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const tint = tone ? toneColors(theme, tone) : null;
  const toneStyle = tint ? { backgroundColor: tint.bg, borderColor: tint.fg + "33" } : null;
  const content = [styles.base, styles[padding], elevated && styles.elevated, toneStyle, style];

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        style={({ pressed }) => [content, pressed && styles.pressed]}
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
