/**
 * List pieces shared by the check-flow screens (Home, Confirm, Portion, Type a dish), from the
 * prototype's `.recent` / `.row-btn` / `.tag` / `.radio` / `.tile` / `.thumb`. Candidates to move into
 * the kit (src/components/ui) once slice 8 screens use them too.
 */
import React from "react";
import { Image, type ImageStyle, Pressable, StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import { HIT_TARGET } from "../theme/tokens";
import { toTone, type Band } from "../utils/verdict";
import { AppText, Icon, type IconName } from "./ui";
import { usePressFeedback } from "./ui/press";

const useStyles = makeStyles((t) => ({
  list: { backgroundColor: t.colors.surface, borderRadius: t.radii.card, overflow: "hidden", ...t.shadows.card },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 14,
    minHeight: 72,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: t.colors.border },
  rowPressed: { backgroundColor: t.colors.surfaceAlt },
  rowText: { flex: 1, minWidth: 0 },
  side: { alignItems: "flex-end", gap: 4 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 30,
    paddingLeft: 8,
    paddingRight: 10,
    borderRadius: t.radii.tag,
  },
  sourceTag: { backgroundColor: t.colors.surfaceAlt },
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
  tile: {
    flexGrow: 1,
    flexBasis: "45%",
    gap: 10,
    padding: 14,
    borderRadius: t.radii.card,
    backgroundColor: t.colors.surfaceAlt,
    minHeight: 118,
  },
  tileIcon: {
    width: HIT_TARGET,
    height: HIT_TARGET,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  thumb: { borderRadius: t.radii.tag, backgroundColor: t.colors.surfaceAlt },
}));

/** White list card with hairline dividers between rows (`.recent`). */
export function ListCard({
  children,
  style,
  testID,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.list, style]} testID={testID}>
      {children}
    </View>
  );
}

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
  first?: boolean;
  testID?: string;
}

/** One 72 px row (`.row-btn`): dish over a muted line, something on the right. */
export function ListRow({ title, subtitle, side, radio, onPress, accessibilityLabel, first, testID }: ListRowProps) {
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
      style={({ pressed }) => [styles.row, !first && styles.rowDivider, pressed && styles.rowPressed, press(pressed)]}
    >
      {radio ? <Radio checked={radio.checked} /> : null}
      <View style={styles.rowText}>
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
export function Radio({ checked }: { checked: boolean }) {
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

const BAND_SYMBOL: Record<Band, IconName> = { low: "safe", medium: "caution", high: "avoid", unknown: "unknown" };

/** State tag (`.tag.v-*`): tint, icon and the verdict word, never colour alone. */
export function BandTag({ band, testID }: { band: Band; testID?: string }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const tone = toneColors(theme, toTone(band));
  return (
    <View style={[styles.tag, { backgroundColor: tone.bg }]} testID={testID}>
      <Icon name={BAND_SYMBOL[band]} size={18} strokeWidth={2.3} color={tone.fg} />
      <AppText variant="label" colorValue={tone.ink} numberOfLines={1}>
        {t(`kit.verdict.word.${band}`)}
      </AppText>
    </View>
  );
}

/** Where a candidate's numbers come from (`.tag.src-ver` / `.t-ai`). Not a verdict: sage, never state colours. */
export function SourceTag({ kind, label }: { kind: "verified" | "estimate" | "label"; label: string }) {
  const theme = useAppTheme();
  const styles = useStyles();
  const color = kind === "verified" ? theme.colors.accentInk : theme.colors.inkSecondary;
  const symbol: IconName = kind === "verified" ? "verified" : kind === "label" ? "package" : "estimate";
  return (
    <View style={[styles.tag, styles.sourceTag]}>
      <Icon name={symbol} size={18} color={color} />
      <AppText variant="label" colorValue={color} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

/** Home tile (`.tile`): sage, white round icon well, title and an optional line. */
export function Tile({
  symbol,
  title,
  subtitle,
  onPress,
  testID,
}: {
  symbol: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  testID?: string;
}) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].filter(Boolean).join(". ")}
      testID={testID}
      style={({ pressed }) => [styles.tile, press(pressed)]}
    >
      <View style={styles.tileIcon}>
        <Icon name={symbol} size={24} color={theme.colors.accentInk} />
      </View>
      <View>
        <AppText variant="tileTitle">{title}</AppText>
        {subtitle ? (
          <AppText variant="caption" color="inkMuted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Photo thumbnail (`.thumb`), decorative. */
export function Thumb({ uri, size = 56 }: { uri: string; size?: number }) {
  const styles = useStyles();
  return (
    <Image
      source={{ uri }}
      style={[styles.thumb as ImageStyle, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no"
      testID="photo-thumb"
    />
  );
}
