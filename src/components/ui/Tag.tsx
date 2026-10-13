import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors } from "../../theme/tones";
import type { AppTheme } from "../../theme/theme";
import { toTone, type Band } from "../../utils/verdict";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";

/** Where the numbers come from. Not a verdict, so never the state colours. */
export type SourceKind = "verified" | "estimate" | "label";

/** The state glyph for each band (verdict disc, band tag). */
export const BAND_SYMBOL: Readonly<Record<Band, IconName>> = {
  low: "safe",
  medium: "caution",
  high: "avoid",
  unknown: "unknown",
};

/** The source glyph: seal for verified numbers, dashed circle for an estimate, package for a label. */
export const SOURCE_SYMBOL: Readonly<Record<SourceKind, IconName>> = {
  verified: "verified",
  estimate: "estimate",
  label: "package",
};

/** Verified numbers read in the accent ink; estimates and labels in ink-2. */
export function sourceColor(theme: AppTheme, kind: SourceKind): string {
  return kind === "verified" ? theme.colors.accentInk : theme.colors.inkSecondary;
}

const useStyles = makeStyles((t) => ({
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 30,
    paddingLeft: 8,
    paddingRight: 10,
    borderRadius: t.radii.tag,
  },
  source: { backgroundColor: t.colors.surfaceAlt },
}));

export interface BandTagProps {
  band: Band;
  /** The words; default is the verdict word (Safe / Caution / Avoid / Not available). */
  label?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** State tag (`.tag.v-*`): tint, icon and words, never colour alone. Recent checks, the recipe list. */
export function BandTag({ band, label, style, testID }: BandTagProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const tone = toneColors(theme, toTone(band));
  return (
    <View style={[styles.tag, { backgroundColor: tone.bg }, style]} testID={testID}>
      <Icon name={BAND_SYMBOL[band]} size={18} strokeWidth={2.3} color={tone.fg} />
      <AppText variant="label" colorValue={tone.ink} numberOfLines={1}>
        {label ?? t(`kit.verdict.word.${band}`)}
      </AppText>
    </View>
  );
}

export interface SourceTagProps {
  kind: SourceKind;
  label: string;
  testID?: string;
}

/**
 * Compact source tag (`.tag.src-ver` / `.t-ai`) for the side of a row; `SourceLine` is the same
 * information as a line under a title. Sage, never the state colours.
 */
export function SourceTag({ kind, label, testID }: SourceTagProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const color = sourceColor(theme, kind);
  return (
    <View style={[styles.tag, styles.source]} testID={testID}>
      <Icon name={SOURCE_SYMBOL[kind]} size={18} color={color} />
      <AppText variant="label" colorValue={color} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}
