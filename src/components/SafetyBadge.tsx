import React from "react";
import { StyleSheet, Text, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import { LEVEL_PRESENTATION, LevelStatus, SAFETY_PRESENTATION, SafetyStatus } from "../utils/safety";
import { useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

interface BaseProps {
  /** "pill" = tinted background with icon + label; "inline" = icon + label, no background; "dot" = icon only (always with accessibilityLabel). */
  variant?: "pill" | "inline" | "dot";
  size?: "sm" | "md";
  style?: ViewStyle;
  /** Override the label (for example a primary concern text). The icon and colour still come from the status. */
  label?: string;
  testID?: string;
}

interface SafetyProps extends BaseProps {
  kind?: "safety";
  status: SafetyStatus;
}

interface LevelProps extends BaseProps {
  kind: "level";
  status: LevelStatus;
}

export type SafetyBadgeProps = SafetyProps | LevelProps;

/**
 * The only way safety or nutrient levels are shown. Colour is never the sole signal:
 * every status renders an icon and (except "dot") a text label, and the accessibility label
 * always carries the text.
 */
export default function SafetyBadge(props: SafetyBadgeProps) {
  const { t } = useTranslation();
  const { variant = "pill", size = "md", style, label, testID } = props;
  const theme = useAppTheme();
  const presentation = props.kind === "level" ? LEVEL_PRESENTATION[props.status] : SAFETY_PRESENTATION[props.status];
  const tone = toneColors(theme, presentation.tone);
  const text = label ?? t(presentation.labelKey);
  const iconSize = size === "sm" ? 14 : 18;
  const fontSize = size === "sm" ? 12 : 14;

  if (variant === "dot") {
    return (
      <View style={style} accessibilityRole="image" accessibilityLabel={text} testID={testID}>
        <Ionicons name={presentation.icon as IoniconName} size={iconSize} color={tone.fg} />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.row,
        variant === "pill" && [styles.pill, { backgroundColor: tone.bg }],
        size === "sm" && variant === "pill" && styles.pillSm,
        style,
      ]}
      accessibilityRole="text"
      accessibilityLabel={text}
      testID={testID}
    >
      <Ionicons name={presentation.icon as IoniconName} size={iconSize} color={tone.fg} />
      <Text style={[styles.label, { color: tone.fg, fontSize }]} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pillSm: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  label: {
    fontWeight: "600",
    flexShrink: 1,
  },
});
