import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { LEVEL_PRESENTATION, type LevelStatus } from "../../utils/safety";
import { toneColors } from "../../theme/tones";
import AppText from "./AppText";
import SafetyBadge from "../SafetyBadge";

export type Unit = "g" | "mg" | "mcg" | "iu" | "kcal" | "percent" | "cm3";

/** Format a nutrient value with its unit through i18n; null/undefined renders "Not available". */
export function useFormatAmount() {
  const { t } = useTranslation();
  return (value: number | null | undefined, unit: Unit, digits = 1): string => {
    if (typeof value !== "number" || !Number.isFinite(value)) return t("safety.notAvailable");
    const rounded = Number.isInteger(value) ? String(value) : value.toFixed(digits);
    return unit === "percent" ? `${rounded}${t("common.units.percent")}` : `${rounded} ${t(`common.units.${unit}`)}`;
  };
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
    gap: t.spacing.sm,
  },
  rowLast: { borderBottomWidth: 0 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
  levelCard: {
    flex: 1,
    backgroundColor: t.colors.surface,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border,
    padding: t.spacing.md,
    gap: t.spacing.xs,
    alignItems: "flex-start",
  },
  symbol: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: t.spacing.xs,
  },
  bar: { height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceAlt, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 4 },
  ring: { alignItems: "center", justifyContent: "center" },
  ringCenter: { position: "absolute", alignItems: "center", justifyContent: "center" },
}));

export interface NutrientRowProps {
  label: string;
  value: number | null | undefined;
  unit: Unit;
  /** Optional level badge next to the value. */
  level?: LevelStatus;
  last?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Label on the left, formatted value (and optional level) on the right. */
export function NutrientRow({ label, value, unit, level, last, style }: NutrientRowProps) {
  const styles = useStyles();
  const fmt = useFormatAmount();
  return (
    <View
      style={[styles.row, last && styles.rowLast, style]}
      accessibilityRole="text"
      accessibilityLabel={`${label}: ${fmt(value, unit)}`}
    >
      <AppText variant="body" color="inkSecondary" style={{ flex: 1 }}>
        {label}
      </AppText>
      <View style={styles.rowRight}>
        {level ? <SafetyBadge kind="level" status={level} variant="inline" size="sm" /> : null}
        <AppText variant="bodyStrong">{fmt(value, unit)}</AppText>
      </View>
    </View>
  );
}

export interface NutrientLevelCardProps {
  /** Short symbol, e.g. "K". */
  symbol: string;
  name: string;
  value: number | null | undefined;
  unit?: Unit;
  level: LevelStatus;
  testID?: string;
}

/** K / P / Na card: symbol, name, level badge, amount. Colour comes from the level's tone. */
export function NutrientLevelCard({ symbol, name, value, unit = "mg", level, testID }: NutrientLevelCardProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const fmt = useFormatAmount();
  const tone = toneColors(theme, LEVEL_PRESENTATION[level].tone);
  return (
    <View style={styles.levelCard} testID={testID}>
      <View style={[styles.symbol, { backgroundColor: tone.bg }]}>
        <AppText variant="label" colorValue={tone.ink}>
          {symbol}
        </AppText>
      </View>
      <AppText variant="caption" color="inkSecondary">
        {name}
      </AppText>
      <SafetyBadge kind="level" status={level} variant="inline" size="sm" />
      <AppText variant="bodyStrong">{fmt(value, unit)}</AppText>
    </View>
  );
}

export interface LimitBarProps {
  label: string;
  value: number | null | undefined;
  limit: number;
  /** 0–100 or null when the value is not usable (renders an empty track + "Not available"). */
  percent: number | null;
  unit?: Unit;
  testID?: string;
}

/** Daily-limit progress bar. Amber past 60 % of the limit, red past 100 %. Never fakes 0 %. */
export function LimitBar({ label, value, limit, percent, unit = "mg", testID }: LimitBarProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const fmt = useFormatAmount();
  const color =
    percent === null
      ? theme.colors.inkMuted
      : percent >= 100
        ? theme.colors.danger
        : percent > 60
          ? theme.colors.warning
          : theme.colors.accent;
  return (
    <View
      style={{ gap: theme.spacing.xs }}
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={percent === null ? undefined : { min: 0, max: 100, now: Math.round(percent) }}
      accessibilityLabel={`${label}: ${fmt(value, unit)} / ${fmt(limit, unit)}`}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <AppText variant="label" color="inkSecondary">
          {label}
        </AppText>
        <AppText variant="label">
          {percent === null ? fmt(null, unit) : `${fmt(value, unit)} / ${fmt(limit, unit, 0)}`}
        </AppText>
      </View>
      <View style={styles.bar}>
        {percent !== null ? (
          <View style={[styles.barFill, { width: `${Math.min(percent, 100)}%`, backgroundColor: color }]} />
        ) : null}
      </View>
    </View>
  );
}

export interface LimitRingProps {
  label: string;
  value: number | null | undefined;
  percent: number | null;
  unit?: Unit;
  size?: number;
  testID?: string;
}

/** Circular daily-limit gauge; grey empty ring with a question mark when the value is unknown. */
export function LimitRing({ label, value, percent, unit = "mg", size = 64, testID }: LimitRingProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const fmt = useFormatAmount();
  const stroke = 6;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const color =
    percent === null
      ? theme.colors.inkMuted
      : percent >= 100
        ? theme.colors.danger
        : percent > 60
          ? theme.colors.warning
          : theme.colors.accent;
  const dash = percent === null ? 0 : (Math.min(percent, 100) / 100) * circumference;
  return (
    <View
      style={{ alignItems: "center", gap: theme.spacing.xs }}
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}: ${fmt(value, unit)}`}
    >
      <View style={[styles.ring, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.colors.surfaceAlt} strokeWidth={stroke} fill="none" />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${dash} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <View style={styles.ringCenter}>
          <AppText variant="tiny" colorValue={color}>
            {percent === null ? "?" : `${Math.round(percent)}%`}
          </AppText>
        </View>
      </View>
      <AppText variant="tiny" color="inkSecondary" center>
        {label}
      </AppText>
      <AppText variant="caption" center>
        {fmt(value, unit, 0)}
      </AppText>
    </View>
  );
}
