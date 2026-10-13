import React, { useId } from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import Svg, { Defs, Pattern, Rect } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import type { DayFit } from "../../utils/verdict";
import AppText, { type AppTextProps } from "./AppText";
import { Icon } from "./Icon";
import { APPROX, formatNumber } from "./format";

export type GaugeUnit = "mg" | "g" | "kcal";

export interface GaugeProps {
  /** Nutrient name above the tube ("Potassium"). */
  label: string;
  unit: GaugeUnit;
  /**
   * One nutrient from `fitsUsualDay()` (src/utils/verdict.ts). For the usual-day card pass a fit
   * computed with a zero portion; the gauge draws numbers only and never decides a status itself.
   */
  fit: DayFit;
  /** usual = usual-day card (muted fill only); portion = room-left card (usual + accent portion). */
  variant?: "usual" | "portion";
  /** The portion is an AI estimate: hatched fill, "≈" before numbers, "about" when spoken. */
  estimate?: boolean;
  /** Keep 22 px above the tube for the over-limit bead (default: on for the portion variant). */
  reserveBeadSpace?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const TUBE_W = 46;
const TUBE_H = 132;

const useStyles = makeStyles((t) => ({
  col: { flex: 1, alignItems: "center", minWidth: 0 },
  name: { marginBottom: t.spacing.sm, minHeight: 17, textAlign: "center" },
  wrap: { alignItems: "center" },
  beadRoom: { paddingTop: 22 },
  tube: {
    width: TUBE_W,
    height: TUBE_H,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.borderStrong,
    padding: 2,
  },
  inner: {
    flex: 1,
    borderRadius: t.radii.pill,
    overflow: "hidden",
    backgroundColor: t.colors.track,
    flexDirection: "column-reverse",
  },
  usual: { backgroundColor: t.colors.fillUsual },
  portion: { backgroundColor: t.colors.fillPortion, borderBottomWidth: 2, borderBottomColor: t.colors.canvas },
  portionEst: {
    borderWidth: 1.5,
    borderColor: t.colors.fillPortion,
    overflow: "hidden",
    backgroundColor: "transparent",
  },
  bead: {
    position: "absolute",
    top: 0,
    alignSelf: "center",
    height: 24,
    minWidth: 24,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  value: { marginTop: 10, textAlign: "center" },
  left: {
    marginTop: 6,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    columnGap: 4,
    rowGap: 2,
  },
  over: { flexDirection: "column" },
  unset: { marginTop: 10, textAlign: "center" },
}));

function pct(share: number): `${number}%` {
  return `${share * 100}%`;
}

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

const NUM_MARK = "\u0001";

/**
 * A translated sentence with one number in it. The number is a nested Latin tabular run, so digits
 * never fall back to the Gujarati face; the words around it keep the parent's face. `template`
 * must be built with `NUM_MARK` standing where the number goes.
 */
function WithNumber({
  template,
  value,
  variant,
  ...rest
}: { template: string; value: string } & Pick<AppTextProps, "variant" | "color" | "colorValue" | "center">) {
  const [before, ...after] = template.split(NUM_MARK);
  return (
    <AppText variant={variant} {...rest}>
      {before}
      <AppText variant={variant} latin style={TABULAR} color={rest.color} colorValue={rest.colorValue}>
        {value}
      </AppText>
      {after.join(NUM_MARK)}
    </AppText>
  );
}

const TABULAR = { fontVariant: ["tabular-nums" as const] };

/** Hatched accent fill for an estimated portion (kit.css `.f-portion.est`: 135°, 5 px on, 4 px off). */
function Hatch({ color }: { color: string }) {
  const id = `hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <Svg width="100%" height="100%" style={{ position: "absolute", top: 0, left: 0 }}>
      <Defs>
        <Pattern id={id} patternUnits="userSpaceOnUse" width={9} height={9} patternTransform="rotate(45)">
          <Rect x={0} y={0} width={5} height={9} fill={color} />
        </Pattern>
      </Defs>
      <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/**
 * Gauge tube (DESIGN.md "Usual-day card" and "Gauge tube with portion"): the limit is the top of the
 * tube; the usual day fills from the bottom in muted green, the portion stacks on it in the accent;
 * over the limit a red bead with an up arrow sits above the tube and the words say "Over by …".
 */
export default function Gauge({
  label,
  unit,
  fit,
  variant = "portion",
  estimate = false,
  reserveBeadSpace,
  style,
  testID,
}: GaugeProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const withPortion = variant === "portion";
  const unitText = t(`common.units.${unit}`);
  const approx = estimate && withPortion ? APPROX : "";
  const num = (n: number) => `${approx}${formatNumber(n)}`;

  const limit = fit.limit > 0 ? fit.limit : null;
  const usualShare = limit !== null && fit.usual !== null ? clamp01(fit.usual / limit) : 0;
  const portionShare =
    withPortion && limit !== null && fit.portion !== null ? Math.min(clamp01(fit.portion / limit), 1 - usualShare) : 0;

  // What the big number shows: the usual day alone, or usual + portion.
  const shown = withPortion ? fit.total : fit.usual;
  const over = fit.status === "over";
  const atLimit = fit.status === "within" && fit.left === 0;

  let spoken: string;
  if (shown === null || limit === null) {
    spoken = `${label}: ${t(withPortion ? "verdict.notAvailable" : "kit.gauge.notSet")}`;
  } else if (!withPortion) {
    spoken = t("kit.gauge.a11yUsual", {
      name: label,
      value: formatNumber(shown),
      limit: formatNumber(limit),
      unit: unitText,
    });
  } else if (estimate) {
    spoken = t("kit.gauge.a11yEstimate", {
      name: label,
      total: formatNumber(shown),
      limit: formatNumber(limit),
      unit: unitText,
    });
  } else {
    spoken = t("kit.gauge.a11yPortion", {
      name: label,
      usual: formatNumber(fit.usual ?? 0),
      portion: formatNumber(fit.portion ?? 0),
      total: formatNumber(shown),
      limit: formatNumber(limit),
      unit: unitText,
    });
  }
  if (over && fit.overBy !== null) {
    spoken = `${spoken}. ${t("verdict.day.overBy", { amount: `${formatNumber(fit.overBy)} ${unitText}` })}`;
  } else if (atLimit) {
    spoken = `${spoken}. ${t("kit.gauge.atLimit")}`;
  }

  const beadSpace = reserveBeadSpace ?? withPortion;

  return (
    <View style={[styles.col, style]} testID={testID} accessible accessibilityRole="image" accessibilityLabel={spoken}>
      <AppText variant="captionStrong" color="inkSecondary" style={styles.name} numberOfLines={2}>
        {label}
      </AppText>
      <View style={[styles.wrap, (beadSpace || over) && styles.beadRoom]}>
        <View style={styles.tube}>
          <View style={styles.inner}>
            {usualShare > 0 ? <View style={[styles.usual, { height: pct(usualShare) }]} /> : null}
            {portionShare > 0 ? (
              <View
                style={[styles.portion, estimate && styles.portionEst, { height: pct(portionShare) }]}
                testID={testID ? `${testID}-portion${estimate ? "-est" : ""}` : undefined}
              >
                {estimate ? <Hatch color={theme.colors.fillPortion} /> : null}
              </View>
            ) : null}
          </View>
        </View>
        {over ? (
          <View style={styles.bead} testID={testID ? `${testID}-bead` : undefined}>
            <Icon name="up" size={16} strokeWidth={2.6} color={theme.colors.onDanger} />
          </View>
        ) : null}
      </View>

      {shown === null || limit === null ? (
        <AppText variant="label" color="unknown" style={styles.unset}>
          {t(withPortion ? "verdict.notAvailable" : "kit.gauge.notSet")}
        </AppText>
      ) : (
        <>
          <AppText variant="gaugeValue" style={styles.value} numberOfLines={1}>
            {num(shown)}
          </AppText>
          <WithNumber
            variant="small"
            color="inkMuted"
            center
            template={t("kit.gauge.of", { limit: NUM_MARK, unit: unitText })}
            value={formatNumber(limit)}
          />
        </>
      )}

      {over && fit.overBy !== null ? (
        <View style={[styles.left, styles.over]}>
          <Icon name="avoid" size={16} strokeWidth={2.4} color={theme.colors.dangerInk} />
          <WithNumber
            variant="captionStrong"
            colorValue={theme.colors.dangerInk}
            center
            template={t("verdict.day.overBy", { amount: `${NUM_MARK} ${unitText}` })}
            value={`${approx}${formatNumber(fit.overBy)}`}
          />
        </View>
      ) : atLimit ? (
        <View style={styles.left}>
          <AppText variant="captionStrong" color="inkSecondary" center>
            {t("kit.gauge.atLimit")}
          </AppText>
        </View>
      ) : fit.status === "within" && fit.left !== null && shown !== null ? (
        <View style={styles.left}>
          <WithNumber
            variant="captionStrong"
            color="inkSecondary"
            center
            template={t("kit.gauge.left", { amount: unit === "mg" ? NUM_MARK : `${NUM_MARK} ${unitText}` })}
            value={num(fit.left)}
          />
        </View>
      ) : null}
    </View>
  );
}

export interface GaugeLegendProps {
  /** Portion swatch hatched and labelled "estimated". */
  estimate?: boolean;
  style?: StyleProp<ViewStyle>;
}

const useLegendStyles = makeStyles((t) => ({
  row: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6, marginHorizontal: 2, marginBottom: 14 },
  item: { flexDirection: "row", alignItems: "center", gap: 6 },
  sw: { width: 14, height: 14, borderRadius: 4 },
  swUsual: { backgroundColor: t.colors.fillUsual },
  swPortion: { backgroundColor: t.colors.fillPortion },
  swEst: { borderWidth: 1.5, borderColor: t.colors.fillPortion, overflow: "hidden" },
  swLimit: { width: 14, height: 0, borderTopWidth: 2, borderStyle: "dashed", borderColor: t.colors.inkSecondary },
}));

/** Legend for a row of portion gauges (`.legend`): usual day, this portion, limit (top). Decorative. */
export function GaugeLegend({ estimate, style }: GaugeLegendProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useLegendStyles();
  return (
    <View style={[styles.row, style]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={styles.item}>
        <View style={[styles.sw, styles.swUsual]} />
        <AppText variant="caption" color="inkSecondary">
          {t("kit.gauge.legendUsual")}
        </AppText>
      </View>
      <View style={styles.item}>
        {estimate ? (
          <View style={[styles.sw, styles.swEst]}>
            <Hatch color={theme.colors.fillPortion} />
          </View>
        ) : (
          <View style={[styles.sw, styles.swPortion]} />
        )}
        <AppText variant="caption" color="inkSecondary">
          {t(estimate ? "kit.gauge.legendEstimate" : "kit.gauge.legendPortion")}
        </AppText>
      </View>
      <View style={styles.item}>
        <View style={styles.swLimit} />
        <AppText variant="caption" color="inkSecondary">
          {t("kit.gauge.legendLimit")}
        </AppText>
      </View>
    </View>
  );
}
