import React from "react";
import { Pressable, View } from "react-native";
import { makeStyles } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { usePressFeedback } from "./press";

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 14,
    minHeight: 72,
  },
  divided: { borderTopWidth: 1, borderTopColor: t.colors.border },
  pressed: { backgroundColor: t.colors.surfaceAlt },
  text: { flex: 1, minWidth: 0 },
  side: { alignItems: "flex-end", gap: 4 },
  radio: {
    width: 24,
    height: 24,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: t.colors.ink },
  radioDot: { width: 12, height: 12, borderRadius: t.radii.pill, backgroundColor: t.colors.ink },
}));

export interface ListRowProps {
  title: string;
  subtitle?: string | null;
  /** Right-hand content (tag, time, grams). */
  side?: React.ReactNode;
  /** Shows a radio before the text; the row then reads as a radio button. */
  radio?: { checked: boolean };
  onPress?: () => void;
  /** Spoken label; defaults to title, subtitle. */
  accessibilityLabel?: string;
  /** Draws the hairline above the row (every row but the first in a list card). */
  divided?: boolean;
  testID?: string;
}

/**
 * One 72 px row of a list card (`.row-btn`): dish over a muted line, something on the right. Put rows
 * in a `<Card padding="none">`; `PersonRow` is the people-list form.
 */
export default function ListRow({
  title,
  subtitle,
  side,
  radio,
  onPress,
  accessibilityLabel,
  divided,
  testID,
}: ListRowProps) {
  const styles = useStyles();
  const press = usePressFeedback();
  const label = accessibilityLabel ?? [title, subtitle].filter(Boolean).join(", ");
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={radio ? "radio" : "button"}
      accessibilityState={radio ? { checked: radio.checked } : undefined}
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [styles.row, divided && styles.divided, pressed && styles.pressed, press(pressed)]}
    >
      {radio ? <Radio checked={radio.checked} /> : null}
      <View style={styles.text}>
        <AppText variant="tileTitle" numberOfLines={2}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="bodySmall" color="inkMuted" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {side ? <View style={styles.side}>{side}</View> : null}
    </Pressable>
  );
}

/** Radio glyph (`.radio`): ring, ink dot when checked. Decorative; the row carries the state. */
function Radio({ checked }: { checked: boolean }) {
  const styles = useStyles();
  return (
    <View
      style={[styles.radio, checked && styles.radioOn]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {checked ? <View style={styles.radioDot} /> : null}
    </View>
  );
}
