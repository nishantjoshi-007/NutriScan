import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { toneColors } from "../../theme/tones";
import { toTone, type Band, type HeadlineNutrient } from "../../utils/verdict";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";

export interface VerdictBlockProps {
  /** Overall band from `servingVerdict()` (or the screen's combined verdict). */
  band: Band;
  /** Nutrients behind the band (`servingVerdict().drivers`), listed under the sentence. */
  drivers?: readonly HeadlineNutrient[];
  /** The one sentence (`.v-text`). */
  text?: string;
  /** Who worked it out (`.v-basis`), e.g. "Worked out by the app from the estimate". */
  basis?: string;
  /** Icon for the basis line: estimate (dashed circle) or verified (seal). */
  basisKind?: "estimate" | "verified" | "label";
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SYMBOL: Record<Band, IconName> = { low: "safe", medium: "caution", high: "avoid", unknown: "unknown" };
const BASIS_SYMBOL: Record<NonNullable<VerdictBlockProps["basisKind"]>, IconName> = {
  estimate: "estimate",
  verified: "verified",
  label: "package",
};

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
 * it never falls back to a good-looking band.
 */
export default function VerdictBlock({
  band,
  drivers,
  text,
  basis,
  basisKind = "estimate",
  style,
  testID,
}: VerdictBlockProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const tone = toneColors(theme, toTone(band));
  const word = t(`kit.verdict.word.${band}`);
  const driverText =
    drivers && drivers.length > 0
      ? t(`kit.verdict.drivers.${band}`, { list: drivers.map((n) => t(`results.${n}`)).join(", ") })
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
          <Icon name={SYMBOL[band]} size={28} strokeWidth={2.4} color={tone.onSolid} />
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
          <Icon name={BASIS_SYMBOL[basisKind]} size={18} color={theme.colors.inkSecondary} />
          <AppText variant="caption" color="inkSecondary">
            {basis}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
