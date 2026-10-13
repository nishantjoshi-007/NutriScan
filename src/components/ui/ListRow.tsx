import React from "react";
import { Pressable, View } from "react-native";
import { makeStyles } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { usePressFeedback } from "./press";
import { findHighlight } from "../../utils/highlight";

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
  hit: { backgroundColor: t.colors.surfaceAltStrong },
  wrap: { flexDirection: "row", alignItems: "center" },
  wrapRow: { flex: 1, minWidth: 0 },
  accessory: { marginRight: t.spacing.md },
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
  /** A second name beside the title, muted (the Gujarati name of a dish, or the English one in Gujarati). */
  titleAlt?: string | null;
  /** A muted line under the title, or a custom line (source icon and word, grams). */
  subtitle?: React.ReactNode;
  /** Marks this text where it appears in the title or the second name (search hits). */
  highlight?: string;
  /** Right-hand content (tag, time, grams). */
  side?: React.ReactNode;
  /** Shows a radio before the text; the row then reads as a radio button. */
  radio?: { checked: boolean };
  /** A row that opens and closes a group: reported as expanded or collapsed. */
  expanded?: boolean;
  /** A separate control after the row (an edit-mode bin); outside the row's own press target. */
  accessory?: React.ReactNode;
  onPress?: () => void;
  /** Spoken label; defaults to title, second name, subtitle (when it is text). */
  accessibilityLabel?: string;
  /** Draws the hairline above the row (every row but the first in a list card). */
  divided?: boolean;
  testID?: string;
}

/** `text` with the first hit of `query` marked (`mark.hit`), found by the same rule as the search. */
function Highlighted({ text, query }: { text: string; query?: string }) {
  const styles = useStyles();
  const hit = query ? findHighlight(text, query) : null;
  if (!hit) return <>{text}</>;
  return (
    <>
      {text.slice(0, hit[0])}
      <AppText style={styles.hit}>{text.slice(hit[0], hit[1])}</AppText>
      {text.slice(hit[1])}
    </>
  );
}

/**
 * One 72 px row of a list card (`.row-btn`): dish over a muted line, something on the right. Put rows
 * in a `<Card padding="none">`; `PersonRow` is the people-list form.
 */
export default function ListRow({
  title,
  titleAlt,
  subtitle,
  highlight,
  side,
  radio,
  expanded,
  accessory,
  onPress,
  accessibilityLabel,
  divided,
  testID,
}: ListRowProps) {
  const styles = useStyles();
  const press = usePressFeedback();
  const spokenSubtitle = typeof subtitle === "string" ? subtitle : null;
  const label = accessibilityLabel ?? [title, titleAlt, spokenSubtitle].filter(Boolean).join(", ");
  let state: { checked: boolean } | { expanded: boolean } | undefined;
  if (radio) state = { checked: radio.checked };
  else if (expanded !== undefined) state = { expanded };
  const row = (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={radio ? "radio" : onPress ? "button" : "text"}
      accessibilityState={state}
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [
        styles.row,
        accessory ? styles.wrapRow : null,
        divided && !accessory && styles.divided,
        pressed && styles.pressed,
        press(pressed),
      ]}
    >
      {radio ? <Radio checked={radio.checked} /> : null}
      <View style={styles.text}>
        <AppText variant="tileTitle" numberOfLines={2}>
          <Highlighted text={title} query={highlight} />
          {titleAlt ? (
            <AppText variant="bodySmall" color="inkMuted">
              {" "}
              <Highlighted text={titleAlt} query={highlight} />
            </AppText>
          ) : null}
        </AppText>
        {typeof subtitle === "string" ? (
          <AppText variant="bodySmall" color="inkMuted" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : (
          (subtitle ?? null)
        )}
      </View>
      {side ? <View style={styles.side}>{side}</View> : null}
    </Pressable>
  );
  if (!accessory) return row;
  // The accessory sits beside the row, not inside it, so it is its own control (`.h-item`).
  return (
    <View style={[styles.wrap, divided && styles.divided]}>
      {row}
      <View style={styles.accessory}>{accessory}</View>
    </View>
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
