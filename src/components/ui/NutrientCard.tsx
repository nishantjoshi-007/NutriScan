import { StyleProp, View, ViewStyle } from "react-native";
import Svg, { Rect } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { BAND_PRESENTATION, isUsableAmount, toTone, type Amount, type Band } from "../../utils/verdict";
import AppText from "./AppText";
import { Icon } from "./Icon";
import { APPROX, formatNumber } from "./format";

export interface NutrientCardProps {
  /** Nutrient name ("Potassium"). */
  label: string;
  /** Amount in this portion; anything but a finite number ≥ 0 renders "Not available". */
  value: Amount;
  unit: "mg" | "g" | "kcal";
  /** Per-serving band from `nutrientBand()` / `servingVerdict().bands`; omit for nutrients without bands. */
  band?: Band;
  /** AI estimate: dashed card, "≈" before the number, 700 instead of 800. */
  estimate?: boolean;
  /** Why the value is missing (`.nt-why`), e.g. "US labels rarely list phosphorus". */
  unavailableReason?: string;
  /**
   * Where this one value comes from when it differs from the rest of the screen (D-060: a barcode
   * value estimated from the ingredients), e.g. "AI estimate". A caption under the level row, and
   * part of the spoken label. Shown only with a value.
   */
  sourceTag?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const LEVEL_BARS: Record<Exclude<Band, "unknown">, number> = { low: 1, medium: 2, high: 3 };

const useStyles = makeStyles((t) => ({
  card: {
    flex: 1,
    minWidth: 0,
    borderRadius: t.radii.card,
    backgroundColor: t.colors.surface,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: t.spacing.md,
    ...t.shadows.card,
  },
  estimate: {
    backgroundColor: "transparent",
    boxShadow: [],
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: t.colors.borderStrong,
  },
  unknown: { backgroundColor: t.colors.unknownSoft, boxShadow: [] },
  valueRow: { flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: 4 },
  band: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  na: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  why: { marginTop: 6 },
  tag: { marginTop: 6 },
}));

/** Three-step level glyph (`.lvl`) in ink-2: the word next to it carries the meaning. */
function LevelGlyph({ on, color }: { on: number; color: string }) {
  const bars = [
    { x: 1, y: 10, h: 5 },
    { x: 8.5, y: 6, h: 9 },
    { x: 16, y: 1, h: 14 },
  ];
  return (
    <Svg width={22} height={16} viewBox="0 0 22 16">
      {bars.map((b, i) => (
        <Rect
          key={i}
          x={b.x}
          y={b.y}
          width={5}
          height={b.h}
          rx={1}
          stroke={color}
          strokeWidth={1.5}
          fill={i < on ? color : "none"}
        />
      ))}
    </Svg>
  );
}

/**
 * Headline nutrient card (DESIGN.md "Nutrient card"): label, 46 / 800 number with its unit, and a
 * level row (glyph + word). The band is never colour-only; a missing value is the unknown card
 * with an icon and "Not available", never a zero or a "low".
 */
export default function NutrientCard({
  label,
  value,
  unit,
  band,
  estimate = false,
  unavailableReason,
  sourceTag,
  style,
  testID,
}: NutrientCardProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const unitText = t(`common.units.${unit}`);

  if (!isUsableAmount(value)) {
    const na = t("verdict.notAvailable");
    return (
      <View
        style={[styles.card, styles.unknown, style]}
        testID={testID}
        accessible
        accessibilityLabel={[label, na, unavailableReason].filter(Boolean).join(". ")}
      >
        <AppText variant="label" color="inkSecondary">
          {label}
        </AppText>
        <View style={styles.na}>
          <Icon name="unknown" size={22} color={theme.colors.unknown} />
          <AppText variant="tileTitle" color="unknown">
            {na}
          </AppText>
        </View>
        {unavailableReason ? (
          <AppText variant="caption" color="inkSecondary" style={styles.why}>
            {unavailableReason}
          </AppText>
        ) : null}
      </View>
    );
  }

  const presentation = band ? BAND_PRESENTATION[band] : null;
  const bandWord = presentation ? t(presentation.labelKey) : null;
  const shown = `${estimate ? APPROX : ""}${formatNumber(value)}`;
  const spokenValue = estimate
    ? t("kit.nutrient.about", { value: formatNumber(value), unit: unitText })
    : `${formatNumber(value)} ${unitText}`;

  return (
    <View
      style={[styles.card, estimate && styles.estimate, style]}
      testID={testID}
      accessible
      accessibilityLabel={[label, spokenValue, bandWord, sourceTag].filter(Boolean).join(", ")}
    >
      <AppText variant="label" color="inkSecondary" numberOfLines={1}>
        {label}
      </AppText>
      <View style={styles.valueRow}>
        <AppText variant={estimate ? "headlineEstimate" : "headline"} numberOfLines={1} adjustsFontSizeToFit>
          {shown}
        </AppText>
        <AppText variant="unit" color="inkMuted">
          {unitText}
        </AppText>
      </View>
      {band && presentation ? (
        <View style={styles.band} testID={testID ? `${testID}-band-${toTone(band)}` : undefined}>
          {band === "unknown" ? (
            <Icon name="help" size={18} color={theme.colors.unknown} />
          ) : (
            <LevelGlyph on={LEVEL_BARS[band]} color={theme.colors.inkSecondary} />
          )}
          <AppText variant="label" color={band === "unknown" ? "unknown" : "ink"}>
            {bandWord}
          </AppText>
        </View>
      ) : null}
      {sourceTag ? (
        <AppText
          variant="caption"
          color="inkSecondary"
          numberOfLines={2}
          style={styles.tag}
          testID={testID ? `${testID}-source` : undefined}
        >
          {sourceTag}
        </AppText>
      ) : null}
    </View>
  );
}
