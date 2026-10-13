import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors } from "../../theme/tones";
import { toTone, type Band, type HeadlineNutrient } from "../../utils/verdict";
import AppText from "./AppText";
import { Icon } from "./Icon";
import type { IconName } from "./icons/paths";
import { BAND_SYMBOL, SOURCE_SYMBOL, type SourceKind } from "./Tag";

/** Nutrients with a daily limit that a portion can push over (the Results gauges). */
export type DayOverNutrient = HeadlineNutrient | "protein";

export interface VerdictBlockProps {
  /** Overall band from `servingVerdict()` (or the screen's combined verdict). */
  band: Band;
  /** Nutrients behind the band (`servingVerdict().drivers`), listed under the sentence. */
  drivers?: readonly HeadlineNutrient[];
  /**
   * Nutrients for which this portion on top of the usual day goes over the daily limit. With a low or
   * medium band the block shows its own danger state, "Over for today", with these as the drivers, so
   * a serving word like "Safe" never sits above "goes over the daily limit". A high band keeps
   * "Avoid"; an unknown band stays unknown.
   */
  dayOver?: readonly DayOverNutrient[];
  /** The one sentence (`.v-text`). */
  text?: string;
  /** Who worked it out (`.v-basis`), e.g. "Worked out by the app from the estimate". */
  basis?: string;
  /** Icon for the basis line: estimate (dashed circle) or verified (seal). */
  basisKind?: SourceKind;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  block: { borderRadius: t.radii.card, paddingTop: t.spacing.lg, paddingHorizontal: t.spacing.lg, paddingBottom: 18 },
  top: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  disc: { width: 48, height: 48, borderRadius: t.radii.pill, alignItems: "center", justifyContent: "center" },
  word: { flex: 1 },
  text: { marginTop: t.spacing.md },
  drivers: { marginTop: t.spacing.sm },
  basis: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: t.spacing.sm },
}));

/**
 * Verdict block (DESIGN.md): state tint, round state disc with the icon, the word in Bricolage 32,
 * one sentence, drivers, optional basis line. Unknown is its own grey state with "Not available";
 * it never falls back to a good-looking band. A low or medium serving that takes the day over a
 * limit (`dayOver`) shows the danger "Over for today" state instead of its serving word.
 */
export default function VerdictBlock({
  band,
  drivers,
  dayOver,
  text,
  basis,
  basisKind = "estimate",
  style,
  testID,
}: VerdictBlockProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const overDay = (band === "low" || band === "medium") && !!dayOver && dayOver.length > 0;
  const state = overDay ? "overDay" : band;
  const tone = toneColors(theme, overDay ? "danger" : toTone(band));
  const symbol: IconName = overDay ? "up" : BAND_SYMBOL[band];
  const word = t(`kit.verdict.word.${state}`);
  const driverList = overDay ? dayOver : drivers;
  const driverText =
    driverList && driverList.length > 0
      ? t(`kit.verdict.drivers.${state}`, { list: driverList.map((n) => t(`results.${n}`)).join(", ") })
      : null;
  const spoken = [t("kit.verdict.label"), word, text, driverText, basis].filter(Boolean).join(". ");

  return (
    <View
      style={[styles.block, { backgroundColor: tone.bg }, style]}
      testID={testID}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={spoken}
    >
      <View style={styles.top}>
        <View style={[styles.disc, { backgroundColor: tone.solid }]}>
          <Icon name={symbol} size={28} strokeWidth={2.4} color={tone.onSolid} />
        </View>
        <AppText variant="verdict" colorValue={tone.ink} style={styles.word}>
          {word}
        </AppText>
      </View>
      {text ? (
        <AppText variant="bodyLarge" style={styles.text}>
          {text}
        </AppText>
      ) : null}
      {driverText ? (
        <AppText variant="label" color="inkSecondary" style={styles.drivers}>
          {driverText}
        </AppText>
      ) : null}
      {basis ? (
        <View style={styles.basis}>
          <Icon name={SOURCE_SYMBOL[basisKind]} size={18} color={theme.colors.inkSecondary} />
          <AppText variant="caption" color="inkSecondary">
            {basis}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
